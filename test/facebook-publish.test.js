import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { watchPosts } from "../lib/watch.js";
import { answerService, KEYS, metaError } from "./fake-services.js";
import { fakeFetch } from "./fake-zernio.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const HOUR = 3_600_000;
const MINUTE = 60_000;
const DAY = 24 * HOUR;
const DUE = 2 * HOUR + MINUTE;
const at = (ms) => new Date(Date.now() + ms).toISOString();
const PHOTO = { type: "image", file: "Posts/beach.jpg", name: "beach.jpg", size: 2_000_000 };
const LINKED = { type: "image", url: "https://cdn.example.com/two.png" };
const REEL = { type: "video", file: "Posts/reel.mp4", name: "reel.mp4" };
const FILES = [{ projectId: project, name: PHOTO.file, type: "image/jpeg", size: 2_000_000 }, { projectId: project, name: REEL.file, type: "video/mp4", size: 60_000_000 }];

async function bench({ state = {}, key: value = KEYS["facebook-person"], fetch: broken = null } = {}) {
  state.requests ||= [];
  state.publishes ??= true;
  state.pagePosts ||= [];
  const notices = [];
  const zernio = fakeFetch(state);
  const app = testPlugin({ ...plugin, routes: { ...plugin.routes, "POST /watch": async ({ body }, ctx) => { await watchPosts(ctx, body.now); return { ok: true }; } } }, {
    permissions, accountSchedules: ["snapshots", "posts"], projectFiles: FILES, web: async () => ({ status: 200, text: "" }),
    noyau: { notify: (notice) => { notices.push(notice); return { sent: true }; }, projects: { links: () => ({ links: [], truncated: false }) } },
    fetch: async (url, init) => {
      assert.ok(!Object.values(KEYS).some((key) => String(url).replace(ITSELF, "").includes(key)), "a token never goes in an address");
      const failed = await broken?.(new URL(url), init, state);
      if (failed) throw failed;
      const reply = answerService(new URL(url), init.headers, state, init);
      return reply ? new Response(JSON.stringify(reply.body), { status: reply.status }) : zernio(url, init);
    },
  });
  const call = async (method, path, options) => { const { status, body } = await app.route(method, path, options); return status === 200 ? body : { status, ...body }; };
  const key = (next = value) => call("PUT", "/connections/facebook", { body: { key: next, project, shared: true } });
  const service = async () => (await call("GET", "/connections", { query: { project } })).services.find(({ id }) => id === "facebook");
  await key();
  const { accounts } = await call("POST", "/accounts", { body: { project, items: [{ network: "facebook", handle: "atlas.page", links: { facebook: "1001" } }] } });
  const all = accounts.map(({ id }) => id);
  const create = async (change) => (await call("POST", "/posts", { body: { project, text: "Hello", accounts: all, at: at(2 * HOUR), ...change } })).post;
  const schedule = (id) => call("POST", `/posts/${id}/schedule`, { body: { project } });
  const plan = async (change) => { const { id } = await create(change); const reply = await schedule(id); assert.equal(reply.post?.status, "scheduled", JSON.stringify(reply)); return reply.post; };
  const later = async (ms) => { state.clock = Date.now() + ms; assert.equal((await app.route("POST", "/watch", { body: { now: state.clock } })).status, 200); };
  const get = async (id) => (await call("GET", `/posts/${id}`, { query: { project } })).post;
  const sync = () => call("POST", "/calendar/sync", { body: { project, from: at(-HOUR), to: at(40 * DAY) } });
  return { app, state, call, key, service, all, create, schedule, plan, later, get, sync, notices, posts: () => state.pagePosts, reels: () => state.reels || [] };
}
// Meta checks a token by itself only in the address.
const ITSELF = /^https:\/\/graph\.facebook\.com\/v[\d.]+\/debug_token\?input_token=[^&]*$/;
const issue = (reply) => reply.issues?.[0].message || reply.error || JSON.stringify(reply);
const seconds = (time) => String(Math.floor(Date.parse(time) / 1000));
const asks = (state, end) => (state.asked || []).filter((line) => line.includes(end)).length;

test("a text with a link is given to Facebook at once, planned there, and published by Facebook alone", async () => {
  const { plan, later, get, sync, posts, notices } = await bench();
  const text = "News: https://example.com/launch.";
  const { id, at: time } = await plan({ text });
  const [post] = posts();
  assert.deepEqual([posts().length, post.message, post.link, post.published, post.scheduled_publish_time], [1, text, "https://example.com/launch", "false", seconds(time)]);
  await sync();
  assert.equal((await get(id)).isThere, true);
  await later(HOUR);
  assert.equal((await get(id)).status, "scheduled");
  // This computer was off for two days: the post went out without it.
  await later(2 * DAY);
  const { status, targets } = await get(id);
  assert.deepEqual([status, targets[0].url, posts().length, notices.length], ["published", `https://www.facebook.com/${post.id}`, 1, 0]);
});

test("a Page of a business portfolio publishes with its own key, and a moment without an answer never stops its post", async () => {
  const state = { noPages: true, scopes: ["pages_show_list", "pages_manage_posts"].map((scope) => ({ scope, target_ids: ["1001", "1002"] })), portfolio: { 1001: { access_token: KEYS["facebook-page"] }, 1002: { name: "Beacon", access_token: "EAAfakepage00002" } } };
  const { plan, later, get, posts } = await bench({ state });
  await plan();
  assert.equal(posts().length, 1);
  const { id, at: time } = await plan({ text: "Later", at: at(40 * DAY) });
  assert.equal(posts().length, 1, "too far ahead for Facebook");
  const { 1001: page } = state.portfolio;
  state.portfolio[1001] = { status: 503, body: {} };
  await later(40 * DAY + MINUTE);
  assert.deepEqual([(await get(id)).status, (await get(id)).at, posts().length], ["scheduled", time, 1]);
  state.portfolio[1001] = page;
  await later(40 * DAY + 20 * MINUTE);
  assert.deepEqual([(await get(id)).status, posts().length], ["published", 2]);
});

test("photos of the project or by address: sent unpublished, then named by the planned post", async () => {
  const { plan, state, posts } = await bench();
  await plan({ media: [PHOTO, LINKED] });
  assert.deepEqual(state.photos.map(({ file, url, published, temporary }) => [file, url, published, temporary]), [["source", undefined, "false", "true"], [undefined, LINKED.url, "false", "true"]]);
  assert.deepEqual([posts()[0]["attached_media[0]"], posts()[0]["attached_media[1]"], posts()[0].unpublished_content_type], ['{"media_fbid":"8500"}', '{"media_fbid":"8501"}', "SCHEDULED"]);
});

test("a reel: sent whole and planned there, then its address", async () => {
  const { plan, later, get, reels } = await bench();
  const { id, at: time } = await plan({ media: [REEL], text: "Reel" });
  assert.deepEqual([reels()[0].file, reels()[0].video_state, reels()[0].description, reels()[0].scheduled_publish_time], [60_000_000, "SCHEDULED", "Reel", seconds(time)]);
  await later(DUE);
  assert.deepEqual([(await get(id)).status, (await get(id)).targets[0].url, reels().length], ["published", `https://www.facebook.com/reel/${reels()[0].id}`, 1]);
});

test("a video Facebook cannot use is said before its time", async () => {
  const { state, plan, later, get, sync } = await bench();
  const { id } = await plan({ media: [REEL] });
  state.reelBroken = true;
  await later(20 * MINUTE);
  await sync();
  const post = await get(id);
  assert.deepEqual([post.status, post.isThere], ["scheduled", false]);
  assert.match(post.note, /could not use this video\. It needs a vertical MP4/);
  await later(DUE);
  await later(DUE + 15 * MINUTE);
  assert.match((await get(id)).targets[0].error, /could not use this video/);
});

test("later than Facebook takes posts: kept here and said, then given to it when it can", async () => {
  const { plan, later, get, sync, posts } = await bench();
  const { id } = await plan({ at: at(35 * DAY) });
  await sync();
  assert.deepEqual([posts().length, (await get(id)).isThere], [0, false]);
  await later(7 * DAY);
  await sync();
  assert.deepEqual([posts().length, (await get(id)).isThere], [1, true]);
});

test("too close for Facebook: Social publishes it at its time, once", async () => {
  const { plan, later, get, posts } = await bench();
  const { id } = await plan({ at: at(8 * MINUTE) });
  assert.equal(posts().length, 0);
  await later(9 * MINUTE);
  await later(24 * MINUTE);
  assert.deepEqual([posts().length, posts()[0].scheduled_publish_time, (await get(id)).status], [1, undefined, "published"]);
});

test("changed, moved, cancelled: the post Facebook has is taken back first", async () => {
  const { call, plan, posts, state, all } = await bench();
  const { id } = await plan();
  const first = posts()[0].id;
  await call("PATCH", `/posts/${id}`, { body: { project, text: "Better", accounts: all, at: at(3 * HOUR) } });
  assert.deepEqual([posts().map(({ message }) => message), state.deleted], [["Better"], [first]]);
  const moved = await call("POST", `/posts/${id}/move`, { body: { project, at: at(5 * HOUR) } });
  assert.deepEqual([posts().length, posts()[0].scheduled_publish_time], [1, seconds(moved.post.at)]);
  assert.equal((await call("POST", `/posts/${id}/cancel`, { body: { project } })).post.status, "cancelled");
  assert.equal(posts().length, 0);
});

test("Facebook does not confirm the deletion: nothing changes here, and no second post is made", async () => {
  const { call, plan, posts, state, all, get } = await bench();
  const { id } = await plan();
  state.deleteAnswer = { status: 503, body: {} };
  const reply = await call("PATCH", `/posts/${id}`, { body: { project, text: "Better", accounts: all, at: at(3 * HOUR) } });
  assert.match(reply.error, /This post is unchanged there: try again in a minute/);
  assert.match((await call("POST", `/posts/${id}/cancel`, { body: { project } })).error, /unchanged there/);
  assert.deepEqual([posts().map(({ message }) => message), (await get(id)).text, (await get(id)).status], [["Hello"], "Hello", "scheduled"]);
  state.deleteAnswer = null;
  await call("PATCH", `/posts/${id}`, { body: { project, text: "Better", accounts: all, at: at(3 * HOUR) } });
  assert.deepEqual(posts().map(({ message }) => message), ["Better"]);
});

test("already out on Facebook: a change does not delete it", async () => {
  const { call, plan, posts, state, all } = await bench();
  const { id } = await plan();
  state.clock = Date.now() + DUE;
  const reply = await call("PATCH", `/posts/${id}`, { body: { project, text: "Better", accounts: all, at: at(3 * HOUR) } });
  assert.match(reply.error, /already published on Facebook/);
  assert.match((await call("POST", `/posts/${id}/cancel`, { body: { project } })).error, /already published on Facebook/);
  assert.deepEqual([posts().map(({ message }) => message), state.deleted], [["Hello"], undefined]);
});

test("the answer is lost when planning: the post is found there, never made twice", async () => {
  const { state, plan, later, get, sync, posts } = await bench({ state: { feedLost: true } });
  const { id } = await plan();
  assert.equal(posts().length, 1);
  state.feedLost = false;
  await later(15 * MINUTE);
  await sync();
  assert.deepEqual([posts().length, (await get(id)).isThere], [1, true]);
  await later(DUE);
  assert.deepEqual([posts().length, (await get(id)).status], [1, "published"]);
});

test("the answer is lost, then the post is cancelled: the one Facebook has is found and deleted", async () => {
  const { state, call, plan, posts } = await bench({ state: { feedLost: true } });
  const { id } = await plan();
  state.feedLost = false;
  assert.equal((await call("POST", `/posts/${id}/cancel`, { body: { project } })).post.status, "cancelled");
  assert.deepEqual([posts().length, state.deleted.length], [0, 1]);
});

test("the answer is lost and Facebook was away until its time: found among the published ones, not sent again", async () => {
  const { state, plan, later, get, posts } = await bench({ state: { feedLost: true } });
  const { id } = await plan();
  state.feedLost = false;
  state.down = "facebook";
  await later(HOUR);
  state.down = null;
  await later(DUE);
  assert.deepEqual([posts().length, (await get(id)).status], [1, "published"]);
});

test("published by Social and the answer is lost: looked for, and never sent again", async () => {
  const found = await bench({ state: { feedLost: true } });
  const first = await found.plan({ at: at(8 * MINUTE) });
  await found.later(9 * MINUTE);
  await found.later(24 * MINUTE);
  assert.deepEqual([found.posts().length, (await found.get(first.id)).status], [1, "published"]);

  const { plan, later, get, state, notices } = await bench({ state: { feedAnswer: metaError(2, 500) } });
  const { id } = await plan({ at: at(8 * MINUTE) });
  for (const minutes of [9, 24, 39]) await later(minutes * MINUTE);
  assert.deepEqual([asks(state, "/1001/feed"), notices.length], [1, 1]);
  assert.match((await get(id)).targets[0].error, /did not confirm this post\. Look at the account/);
});

test("two checks at the same time make one post there", async () => {
  const { plan, later, posts } = await bench();
  await plan({ at: at(35 * DAY) });
  await Promise.all([later(7 * DAY), later(7 * DAY)]);
  assert.equal(posts().length, 1);
});

test("changed while Facebook is receiving it: asked to wait, so that no copy is left there", async () => {
  let edit = null;
  let reply;
  const { call, plan, later, posts } = await bench({ fetch: async (url, init) => { if (url.pathname.endsWith("/feed") && init.method === "POST" && edit) { const work = edit; edit = null; reply = await work(); } } });
  const { id } = await plan({ at: at(35 * DAY) });
  edit = () => call("POST", `/posts/${id}/cancel`, { body: { project } });
  await later(7 * DAY);
  assert.deepEqual([reply.status, posts().length], [409, 1]);
  assert.match(reply.error, /is receiving this post/);
  assert.equal((await call("POST", `/posts/${id}/cancel`, { body: { project } })).post.status, "cancelled");
  assert.equal(posts().length, 0);
});

test("deleted on Facebook by hand: said at its time", async () => {
  const { state, plan, later, get } = await bench();
  const { id } = await plan();
  state.pagePosts.length = 0;
  await later(DUE);
  assert.match((await get(id)).targets[0].error, /was deleted in Facebook/);
});

test("the right is missing: the figures stay, and the reason is said", async () => {
  const { service, create, schedule } = await bench({ state: { publishes: false } });
  const { can, note, accounts } = await service();
  assert.deepEqual([can, accounts[0].publishes], [["stats", "posts", "insights"], false]);
  assert.match(note, /only reads figures/);
  assert.match(issue(await schedule((await create()).id)), /only reads figures/);
  const other = await bench({ state: { pageTasks: ["ANALYZE"] } });
  assert.equal((await other.service()).accounts[0].publishes, false, "a role on the Page that cannot create content");
});

test("what cannot be known is not called missing: the key of a Page, or Facebook away", async () => {
  const page = await bench({ key: KEYS["facebook-page"] });
  const known = await page.service();
  assert.deepEqual([known.accounts[0].publishes, known.can], [null, ["stats", "publish", "posts", "insights"]]);
  await page.plan();
  assert.equal(page.posts().length, 1, "it can still publish");
  const away = await bench({ state: { permissionsDown: true } });
  assert.equal((await away.service()).accounts[0].publishes, null);
});

test("the right is lost after planning far ahead: said on the post, then at its time", async () => {
  const { state, plan, later, get, sync, notices } = await bench();
  const { id } = await plan({ at: at(35 * DAY) });
  state.publishes = false;
  await later(7 * DAY);
  await sync();
  assert.match((await get(id)).note, /did not take this post in advance: This Facebook key cannot publish on this Page/);
  await later(35 * DAY + MINUTE);
  assert.match((await get(id)).targets[0].error, /cannot publish on this Page/);
  assert.equal(notices.length, 1);
});

test("the key is deleted: what Facebook has stays there and is said, the rest is lost", async () => {
  const { call, plan, posts, service, later, get } = await bench();
  const there = await plan();
  const here = await plan({ text: "Far", at: at(35 * DAY) });
  await call("POST", "/calendar/sync", { body: { project, from: at(-HOUR), to: at(40 * DAY) } });
  await call("DELETE", "/connections/facebook", { query: { project } });
  assert.deepEqual((await service()).held.map(({ count, lost = false }) => [count, lost]), [[1, false], [1, true]]);
  assert.equal(posts().length, 1);
  await later(DUE);
  assert.equal((await get(there.id)).status, "scheduled", "nobody here can tell: not called a failure");
  await later(35 * DAY + MINUTE);
  assert.equal((await get(here.id)).status, "failed");
});

test("reasons given before planning", async () => {
  const { create, schedule } = await bench();
  for (const [change, expected] of [
    [{ media: [REEL, PHOTO] }, /one video, or photos/],
    [{ media: Array.from({ length: 11 }, () => LINKED) }, /10 photos/],
    [{ media: [{ ...PHOTO, size: 5_000_000 }] }, /4 MB at most/],
    [{ media: [{ type: "image", url: "https://cdn.example.com/a.webp" }] }, /JPEG and PNG/],
    [{ media: [{ type: "gif", url: "https://cdn.example.com/a.gif" }] }, /not GIFs/],
  ]) assert.match(issue(await schedule((await create(change)).id)), expected);
});

test("neither a token nor Facebook's own words leave the server", async () => {
  const { app, plan, later, get, notices, service } = await bench({ state: { feedAnswer: metaError(100, 400) } });
  const { id } = await plan();
  await later(DUE);
  assert.match((await get(id)).targets[0].error, /Facebook refused this post/);
  assert.ok(!JSON.stringify([await get(id), notices, await service(), app.storage()]).match(/private words|EAAfake/));
});

// A reel whose last answer was lost, while Facebook still prepares the video.
const lostReel = async (change = {}, more = {}) => {
  const made = await bench({ state: { feedLost: true, reelWorking: true, ...more } });
  const { id } = await made.plan({ media: [REEL], ...change });
  Object.assign(made.state, { feedLost: false, finishMissed: false });
  assert.equal(made.reels().length, 1);
  return { ...made, id, starts: () => made.state.reelCount };
};

test("a reel whose answer is lost and that Facebook still prepares: never sent a second time by the next checks", async () => {
  const { state, later, sync, get, id, starts } = await lostReel();
  for (const minutes of [15, 30, 60]) await later(minutes * MINUTE);
  await sync();
  assert.deepEqual([starts(), (await get(id)).isThere], [1, false]);
  state.reelWorking = false;
  await later(75 * MINUTE);
  await sync();
  assert.deepEqual([starts(), (await get(id)).isThere], [1, true]);
  await later(DUE);
  assert.deepEqual([starts(), (await get(id)).status], [1, "published"]);
});

test("the same reel when its time comes: waited for, then published, or its owner is told to look", async () => {
  const out = await lostReel();
  await out.later(DUE);
  await out.later(DUE + 15 * MINUTE);
  assert.deepEqual([out.starts(), (await out.get(out.id)).status], [1, "scheduled"]);
  out.state.reelWorking = false;
  await out.later(DUE + 30 * MINUTE);
  assert.deepEqual([out.starts(), (await out.get(out.id)).status], [1, "published"]);

  const silent = await lostReel();
  for (const minutes of [0, 30, 75, 90]) await silent.later(DUE + minutes * MINUTE);
  assert.deepEqual([silent.starts(), silent.notices.length], [1, 1]);
  assert.match((await silent.get(silent.id)).targets[0].error, /did not confirm this post\. Look at the account/);
});

test("the same reel cancelled or changed: the first video is deleted, or nothing changes", async () => {
  const { state, call, id, reels, get, all, starts } = await lostReel();
  const [{ id: first }] = reels();
  state.deleteAnswer = metaError(100, 400);
  assert.match((await call("POST", `/posts/${id}/cancel`, { body: { project } })).error, /unchanged there/);
  assert.deepEqual([(await get(id)).status, reels().length], ["scheduled", 1]);
  state.deleteAnswer = null;
  await call("PATCH", `/posts/${id}`, { body: { project, text: "Better", media: [REEL], accounts: all, at: at(3 * HOUR) } });
  assert.deepEqual([state.deleted, reels().map(({ description }) => description), starts()], [[first], ["Better"], 2]);
  state.reelWorking = false;
  assert.equal((await call("POST", `/posts/${id}/cancel`, { body: { project } })).post.status, "cancelled");
  assert.equal(reels().length, 0);
});

test("a reel sent at its time whose answer is lost: its video is followed, never sent again", async () => {
  const { state, later, get, starts, id } = await (async () => {
    const made = await bench({ state: { feedLost: true, reelWorking: true } });
    const post = await made.plan({ media: [REEL], at: at(8 * MINUTE) });
    await made.later(9 * MINUTE);
    return { ...made, id: post.id, starts: () => made.state.reelCount };
  })();
  await later(24 * MINUTE);
  assert.deepEqual([starts(), (await get(id)).status], [1, "scheduled"]);
  state.reelWorking = false;
  await later(39 * MINUTE);
  assert.deepEqual([starts(), (await get(id)).status], [1, "published"]);
});

test("the last request of a reel never arrived: its video is deleted, and another is sent only once it is gone", async (t) => {
  const { state, later, get, sync, reels, starts, id } = await lostReel({ at: at(6 * HOUR) }, { feedLost: false, reelWorking: false, finishMissed: true });
  const [{ id: first }] = reels();
  await later(15 * MINUTE);
  assert.deepEqual([starts(), state.deleted], [1, undefined]);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 45 * MINUTE });
  state.deleteAnswer = { status: 503, body: {} };
  await later(0);
  assert.equal(starts(), 1, "not deleted: no second video");
  state.deleteAnswer = null;
  await later(0);
  assert.deepEqual([starts(), state.deleted], [1, [first]]);
  await later(0);
  await sync();
  assert.deepEqual([starts(), reels().length, (await get(id)).isThere], [2, 1, true]);
});

test("Facebook refused the last request of a reel: said, and tried once more at its time", async () => {
  const { state, plan, later, get, sync } = await bench({ state: { finishRefused: true } });
  const { id } = await plan({ media: [REEL] });
  await sync();
  assert.match((await get(id)).note, /did not take this post in advance/);
  state.finishRefused = false;
  await later(DUE);
  await later(DUE + 15 * MINUTE);
  assert.deepEqual([state.reelCount, (await get(id)).status], [2, "published"]);
});

test("the answer is lost, then Noyau is off for more than 6 hours: looked for, and never called unpublished", async () => {
  const found = await bench({ state: { feedLost: true } });
  const first = await found.plan();
  found.state.feedLost = false;
  await found.later(DAY);
  assert.deepEqual([found.posts().length, (await found.get(first.id)).status], [1, "published"]);

  const lost = await bench({ state: { feedLost: true } });
  const second = await lost.plan();
  lost.state.feedLost = false;
  lost.state.pagePosts.length = 0;
  await lost.later(DAY);
  assert.equal(lost.posts().length, 0, "too late to send it");
  assert.match((await lost.get(second.id)).targets[0].error, /did not confirm this post\. Look at the account/);
});

test("the answer is lost, then the key loses its access: its owner is told to look, not that it failed", async () => {
  const { state, plan, later, get } = await bench({ state: { feedLost: true } });
  const { id } = await plan();
  state.feedLost = false;
  state.facebookToken = "another";
  await later(DUE);
  assert.match((await get(id)).targets[0].error, /did not confirm this post\. Look at the account/);
});

test("too many planned posts to find a lost one: not taken for missing", async () => {
  const { state, plan, later, call, posts } = await bench({ state: { feedLost: true, manyPlanned: true } });
  const { id } = await plan();
  state.feedLost = false;
  await later(15 * MINUTE);
  assert.equal(posts().length, 1);
  assert.match((await call("POST", `/posts/${id}/cancel`, { body: { project } })).error, /too many planned posts/);
  assert.equal(posts().length, 1);
});

test("the key is deleted while an answer is lost: its owner is told to look, and a new key does not send it again", async () => {
  const { state, call, key, plan, later, get, posts, service, notices } = await bench({ state: { feedLost: true } });
  const { id } = await plan();
  state.feedLost = false;
  await call("DELETE", "/connections/facebook", { query: { project } });
  const said = /did not confirm this post\. Look at the account/;
  assert.deepEqual([(await get(id)).status, (await service()).held], ["failed", []]);
  assert.match((await get(id)).targets[0].error, said);
  await key();
  await later(DUE);
  await later(DAY);
  assert.deepEqual([posts().length, notices.length], [1, 1]);
  assert.match((await get(id)).targets[0].error, said);
});

test("the key is deleted right after planning, before the calendar was read again: the post Facebook has is not called lost", async () => {
  const { call, plan, later, get, service } = await bench();
  const { id } = await plan();
  await call("DELETE", "/connections/facebook", { query: { project } });
  assert.deepEqual((await service()).held.map(({ count, lost = false }) => [count, lost]), [[1, false]]);
  await later(DUE);
  assert.equal((await get(id)).status, "scheduled");
});

test("the key is deleted while Social is sending the post: told to look, never sent again", async () => {
  let leave = null;
  const { call, key, plan, later, get, posts } = await bench({ fetch: async (url, init) => { if (url.pathname.endsWith("/feed") && init.method === "POST" && leave) { const work = leave; leave = null; await work(); } } });
  const { id } = await plan({ at: at(8 * MINUTE) });
  leave = () => call("DELETE", "/connections/facebook", { query: { project } });
  await later(9 * MINUTE);
  assert.match((await get(id)).targets[0].error, /did not confirm this post\. Look at the account/);
  await key();
  await later(24 * MINUTE);
  assert.equal(posts().length, 1);
});
