import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { addDays, dayOf } from "../lib/stats.js";
import { readRange } from "../lib/voice.js";
import { linkOf } from "../ui-src/link.js";
import { agentsFile } from "./fake-agents.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const other = "project-def-1b2c3d";
const DAY = 86_400_000;
const today = dayOf(Date.now());
const at = (days) => new Date(Date.now() + days * DAY).toISOString();

async function bench() {
  const file = { ...agentsFile(), planned: [{ network: "instagram", handle: "atlas.app", title: "Launch reel", at: at(3).replace(/\.\d+Z$/, "Z"), automation: "Launch plan" }] };
  const app = testPlugin(plugin, {
    permissions, accountSchedules: ["snapshots"],
    noyau: { projects: { data: ({ projectId }) => (projectId === project ? { data: structuredClone(file), updatedAt: new Date(Date.now() - 3_600_000).toISOString() } : { data: null, updatedAt: null }), list: () => ({ projects: [{ id: project, name: "Atlas" }, { id: other, name: "Orbit" }] }), links: () => ({ links: [], truncated: false }) } },
  });
  const call = async (method, path, options) => { const { status, body } = await app.route(method, path, options); return status === 200 ? body : { status, ...body }; };
  await call("POST", "/accounts", { body: { project, items: [{ network: "instagram", handle: "atlas.app" }, { network: "telegram", handle: "atlas_news" }] } });
  const { accounts } = await call("POST", "/accounts", { body: { project: other, items: [{ network: "x", handle: "orbit_hq" }] } });
  await call("GET", "/dashboard", { query: { project } });
  const ask = (route, query) => call("GET", `/voice/${route}`, { query });
  return { call, ask, orbitX: accounts[0].id };
}

test("voice range: the host's from, to and days; the last 7 days without one; a bad one refused", () => {
  const now = Date.parse(`${today}T12:00:00Z`);
  assert.deepEqual(readRange({ from: "2026-03-01", to: "2026-03-08", days: "7" }, now), { from: "2026-03-01", to: "2026-03-08", days: 7 });
  assert.deepEqual(readRange({}, now), { from: addDays(today, -7), to: today, days: 7 });
  assert.deepEqual(readRange({ from: "2026-10-28" }, now), { from: "2026-10-28", to: "2026-10-28", days: 0 });
  for (const query of [{ from: "28/10/2026" }, { from: "2026-03-08", to: "2026-03-01" }, { from: "2024-01-01", to: "2026-01-01" }]) assert.throws(() => readRange(query, now), { statusCode: 400 }, JSON.stringify(query));
});

test("voice figures: followers on the last day against the first, a daily figure summed, impressions as views, each account", async () => {
  const { ask } = await bench();
  const week = { project, from: addDays(today, -7), to: today, days: "7" };
  const followers = await ask("figures", { ...week, metric: "followers" });
  // Instagram 5690 against 5620, Telegram 890 against 883.
  assert.deepEqual([followers.label, followers.value, followers.previous, followers.delta], ["Followers", 6580, 6503, 77]);
  assert.ok(Math.abs(followers.pct - 77 / 6503) < 1e-9);
  assert.deepEqual(followers.accounts.map(({ network, handle, value, delta }) => [network, handle, value, delta]), [["Instagram", "@atlas.app", 5690, 70], ["Telegram", "@atlas_news", 890, 7]]);
  const views = await ask("figures", { ...week, metric: "impressions" });
  // 1000 a day on Instagram, 7 days of figures, not 8. Telegram gives none: it is counted apart.
  assert.deepEqual([views.metric, views.label, views.value, views.previous, views.delta, views.without], ["views", "Views", 7000, 7000, 0, 1]);
  const rate = await ask("figures", { ...week, metric: "engagement" });
  assert.equal(rate.value, null, "a rate is not summed");
  assert.ok(rate.accounts[0].value > 0.05 && rate.accounts[0].value < 0.07);
  assert.equal((await ask("figures", { ...week, metric: "hearts" })).status, 400);
  assert.equal((await ask("figures", { project: "project-zzz-000000", metric: "followers" })).status, 404);
});

test("voice planned: one day or a period, in every project or one, drafts and the agents' plan, small", async () => {
  const { call, ask, orbitX } = await bench();
  await call("POST", "/posts", { body: { project: other, text: "Orbit teaser\n\nwith a second paragraph", accounts: [orbitX], media: [], at: at(3), timezone: "UTC" } });
  const day = addDays(today, 3);
  const all = await ask("planned", { from: day, to: day, days: "0" });
  assert.deepEqual(all.posts.map(({ project: name, status, source, text, accounts }) => [name, status, source, text, accounts]), [
    ["Atlas", "automatic", "agents' file", "Launch reel", ["Instagram @atlas.app"]],
    ["Orbit", "draft", "Social", "Orbit teaser with a second paragraph", ["X @orbit_hq"]],
  ]);
  assert.equal(all.count, 2);
  assert.deepEqual((await ask("planned", { project: other, from: day, to: day })).posts.map(({ project: name }) => name), ["Orbit"]);
  assert.equal((await ask("planned", { from: addDays(today, 4), to: addDays(today, 30) })).count, 0);
});

test("voice accounts: networks, handles and the last follower count of a project", async () => {
  const { ask } = await bench();
  assert.deepEqual((await ask("accounts", { project })).accounts, [
    { network: "Instagram", handle: "@atlas.app", followers: 5690, on: today, read: true },
    { network: "Telegram", handle: "@atlas_news", followers: 890, on: today, read: true },
  ]);
});

test("a voice link opens a tab with its filters; anything unknown is left out", () => {
  const known = { projects: [{ id: project }], networks: [{ id: "instagram", label: "Instagram" }, { id: "x", label: "X" }] };
  assert.deepEqual(linkOf({ params: { project, metric: "Impressions", from: "2026-03-01", to: "2026-03-08", days: 7, network: "Twitter" } }, known), { tab: "overview", metric: "views", network: "x", date: null, project, compare: 7, range: 7 });
  assert.deepEqual(linkOf({ params: { tab: "calendar", date: "2026-10-28", project: "project-zzz-000000" } }, known), { tab: "calendar", metric: null, network: null, date: "2026-10-28", project: null });
  assert.deepEqual(linkOf({ params: { days: 90, metric: "hearts", tab: "settings" } }, known), { tab: "overview", metric: null, network: null, date: null, project: null, compare: 30, range: 90 });
  // The link id alone is enough to know the page: "open the calendar" comes without any param.
  assert.deepEqual(linkOf({ link: "calendar", params: {} }, known), { link: "calendar", tab: "calendar", metric: null, network: null, date: null, project: null });
  assert.equal(linkOf({ link: "figures", params: { project } }, known).tab, "overview");
  assert.equal(linkOf({ link: "tab", params: { tab: "brand" } }, known).tab, "brand");
  assert.equal(linkOf(`${project}/post-1`, known), null, "a notification's item is not a link");
  assert.equal(linkOf(null, known), null);
});
