import assert from "node:assert/strict";
import test from "node:test";
import { addDays, firstFollowers, periodOf, series, snapshots, summary } from "../lib/stats.js";

const today = "2026-03-01";
const account = (entries, source = "zernio") => ({ days: snapshots(Object.fromEntries(entries.map(([back, values]) => [addDays(today, -back), { [source]: { at: 1, ...values } }]))) });

test("followers: number and percentage against 7 and 30 days earlier", () => {
  const item = account([[30, { followers: 1000 }], [7, { followers: 1200 }], [0, { followers: 1500 }]]);
  assert.deepEqual(summary([item], { today, compare: 7 }).followersDelta, { value: 300, percent: 0.25, since: addDays(today, -7), accounts: 1, of: 1 });
  assert.deepEqual(summary([item], { today, compare: 30 }).followersDelta, { value: 500, percent: 0.5, since: addDays(today, -30), accounts: 1, of: 1 });
});

test("a missed day uses the nearest earlier snapshot, never a later one", () => {
  const item = account([[9, { followers: 900 }], [6, { followers: 990 }], [0, { followers: 1000 }]]);
  const delta = summary([item], { today, compare: 7 }).followersDelta;
  assert.equal(delta.value, 100);
  assert.equal(delta.since, addDays(today, -9));
  assert.equal(summary([account([[6, { followers: 990 }], [0, { followers: 1000 }]])], { today, compare: 7 }).followersDelta, null, "no earlier snapshot, no made-up delta");
});

test("today not read yet: the last snapshot stands and is compared from its own day", () => {
  const item = account([[9, { followers: 900 }], [2, { followers: 1000 }]]);
  assert.equal(summary([item], { today, compare: 7 }).followersDelta.value, 100);
});

test("a total compares the same accounts on both dates", () => {
  const old = account([[7, { followers: 100 }], [0, { followers: 110 }]]);
  const recent = account([[0, { followers: 5000 }]]);
  const total = summary([old, recent], { today, compare: 7 });
  assert.equal(total.followers, 5110);
  assert.deepEqual(total.followersDelta, { value: 10, percent: 0.1, since: addDays(today, -7), accounts: 1, of: 2 });
});

test("engagement rate: interactions over views of the last 7 days, reach when there are no views", () => {
  const days = Array.from({ length: 14 }, (_, back) => [back, { views: 100, likes: back < 7 ? 8 : 4, comments: 2 }]);
  const result = summary([account(days)], { today, compare: 7 });
  assert.equal(result.engagement, 0.1);
  assert.equal(result.interactions, 70);
  assert.ok(Math.abs(result.engagementDelta.value - 0.04) < 1e-9);
  assert.equal(result.engagementDelta.days, 7);
  assert.equal(summary([account([[0, { reach: 50, likes: 5 }]])], { today, compare: 7 }).engagement, 0.1);
  assert.equal(summary([account([[0, { likes: 5 }]])], { today, compare: 7 }).engagement, null, "no audience, no rate");
  assert.equal(summary([account([[0, { views: 0, likes: 0 }]])], { today, compare: 7 }).engagement, null);
});

test("Zernio wins over the public page for the same day", () => {
  const [day] = snapshots({ [today]: { web: { at: 2, followers: 1200, approx: true }, zernio: { at: 1, followers: 1234 } } });
  assert.deepEqual(day.followers, { value: 1234, source: "zernio", at: 1 });
});

test("chart: an account that starts later does not look like growth, a missed day keeps the last value", () => {
  const points = series([account([[3, { followers: 10 }], [0, { followers: 12 }]]), account([[1, { followers: 100 }]])], { today, range: 7 });
  assert.deepEqual(points.map(({ followers, accounts }) => [followers, accounts]), [[110, 1], [110, 1], [110, 2], [112, 2]]);
  assert.deepEqual(series([], { today, range: 7 }), []);
  // Views of days before the first count are not followers: nothing is made up there, and flows are never carried.
  const late = series([account([[2, { views: 100, likes: 5 }], [0, { followers: 50, views: 100, likes: 10 }]])], { today, range: 7 });
  assert.deepEqual(late.map(({ followers, interactions }) => [followers, interactions]), [[null, 5], [null, 5], [50, 15]]);
  assert.equal(firstFollowers([], today), null);
});

test("the change and the chart say the same thing, an account left unread and a new one included", () => {
  const accounts = [account([[9, { followers: 100 }], [7, { followers: 104 }], [0, { followers: 110 }]]), account([[8, { followers: 900 }], [5, { followers: 940 }], [2, { followers: 1000 }]]), account([[0, { followers: 5000 }]])];
  const { followers, followersDelta } = summary(accounts, { today, compare: 7 });
  const points = series(accounts, { today, range: 30 });
  assert.equal(points.at(-1).followers, followers);
  assert.equal(points.at(-1).followers - points.at(-8).followers, followersDelta.value);
  assert.deepEqual([followersDelta.value, followersDelta.accounts, followersDelta.of], [106, 2, 3]);
});

test("sources of one day: the chosen service, another service, the agents' file, then the public page", () => {
  const read = (history, first) => snapshots({ [today]: history }, first)[0].followers.source;
  const all = { web: { at: 1, followers: 1 }, agents: { at: 1, followers: 2 }, one: { at: 1, followers: 3 }, two: { at: 1, followers: 4 } };
  assert.equal(read(all, "two"), "two");
  assert.equal(read({ web: all.web, agents: all.agents, one: all.one }), "one");
  assert.equal(read({ web: all.web, agents: all.agents }), "agents");
});

test("period: every figure a source gave, summed over the days, and null when none gave it", () => {
  const item = account([[40, { followers: 800 }], [30, { followers: 1000, views: 999 }], [2, { followers: 1100, views: 400, likes: 30, comments: 6 }], [0, { followers: 1200, views: 600, likes: 50, posts: 12 }]]);
  const figures = periodOf(item.days, { today, range: 30 });
  assert.deepEqual(figures, {
    followers: 1200, approx: false, change: 200, posts: 12, views: 1000, reach: null, likes: 80, comments: 6, shares: null, saves: null,
    interactions: 86, engagement: 0.086, sources: ["zernio"],
  });
  const page = periodOf(account([[0, { followers: 50 }]], "web").days, { today, range: 7 });
  assert.deepEqual([page.followers, page.change, page.views, page.engagement, page.sources], [50, null, null, null, ["web"]]);
});

test("flows: each daily figure over the compared days, its change against the days before, and per day in the chart", () => {
  // The last figures are of yesterday: the week ends there, not on a day nobody has read yet.
  const busy = account([[9, { views: 100, likes: 4 }], [8, { views: 100 }], [2, { views: 300, likes: 6 }], [1, { views: 200 }]]);
  const fresh = account([[1, { views: 50 }]]);
  const { flows } = summary([busy, fresh], { today, compare: 7 });
  assert.deepEqual(flows.views, { value: 550, since: addDays(today, -8), until: addDays(today, -1), delta: { value: 300, percent: 1.5 } }, "the new account counts in the total, not in the change");
  assert.deepEqual([flows.likes.value, flows.likes.delta], [6, { value: 2, percent: 0.5 }]);
  assert.equal(flows.reach, null, "a figure no account gives is not offered");
  assert.deepEqual(summary([account([[0, { followers: 10 }]])], { today, compare: 7 }).flows.views, null);
  const points = series([busy, fresh], { today, range: 3 });
  assert.deepEqual(points.map(({ views, likes }) => [views, likes]), [[300, 6], [250, null], [null, null]]);
});
