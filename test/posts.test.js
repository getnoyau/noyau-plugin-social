import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { fakeFetch, KEY } from "./fake-zernio.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const inMs = (ms) => new Date(Date.now() + ms).toISOString();
const period = { from: inMs(-20 * DAY), to: inMs(20 * DAY) };
const image = { type: "image", url: "https://cdn.example.com/launch.jpg" };

async function bench({ connect = true, state = {} } = {}) {
  Object.assign(state, { requests: [], posts: [], published: [] });
  const app = testPlugin(plugin, { permissions, accountSchedules: ["snapshots"], fetch: fakeFetch(state), web: async () => ({ status: 200, text: "" }), noyau: { projects: { links: () => ({ links: [], truncated: false }) } } });
  const call = async (method, path, options) => {
    const { status, body } = await app.route(method, path, options);
    return status === 200 ? body : { status, ...body };
  };
  if (connect) await call("PUT", "/connections/zernio", { body: { key: KEY } });
  const items = [{ network: "instagram", handle: "atlas.app", links: { zernio: "acc-instagram" } }, { network: "x", handle: "atlas_hq", links: { zernio: "acc-x" } }, { network: "telegram", handle: "atlas_news" }];
  const { accounts } = await call("POST", "/accounts", { body: { project, items } });
  const [instagram, x, telegram] = accounts.map(({ id }) => id);
  // The first opening asks for a run of its own: opening.test.js.
  await call("GET", "/accounts", { query: { project } });
  state.requests.length = 0;
  const body = (change) => ({ project, text: "Hello", accounts: [x], media: [], at: inMs(2 * DAY), timezone: "Europe/Paris", ...change });
  const create = async (change) => (await call("POST", "/posts", { body: body(change) })).post;
  const schedule = (id, more) => call("POST", `/posts/${id}/schedule`, { body: { project, ...more } });
  const sync = () => call("POST", "/calendar/sync", { body: { project, ...period } });
  const stored = () => app.storage()[`posts.${project.slice(8)}`]?.posts || app.storage()[`posts.${project}`].posts;
  return { app, state, call, body, create, schedule, sync, stored, instagram, x, telegram };
}
const writes = (state) => state.requests.filter((line) => !line.startsWith("GET ") && !line.endsWith("/validations"));

test("a draft stays in Noyau: created, edited and deleted without a request to Zernio", async () => {
  const { state, call, create, body, x, instagram } = await bench();
  const post = await create({ at: null, text: " Idea\r\nsecond line " });
  assert.deepEqual([post.status, post.text, post.at], ["draft", " Idea\nsecond line", null]);
  const edited = await call("PATCH", `/posts/${post.id}`, { body: body({ accounts: [x, instagram, "unknown"], media: [image] }) });
  assert.deepEqual(edited.post.targets.map(({ network, handle, }) => [network, handle]), [["x", "atlas_hq"], ["instagram", "atlas.app"]]);
  const board = await call("GET", "/calendar", { query: { project, ...period } });
  assert.deepEqual([board.posts.length, board.undated.length, board.connected], [1, 0, true]);
  assert.deepEqual(await call("DELETE", `/posts/${post.id}`, { query: { project } }), { ok: true });
  assert.deepEqual(state.requests, []);
  assert.equal((await call("POST", "/posts", { body: body({ text: "  ", accounts: [] }) })).status, 400);
});

test("schedule, move, cancel: Zernio holds one post, then none, and nothing is ever published", async () => {
  const { app, state, create, schedule, call, body, x, instagram } = await bench();
  const post = await create({ accounts: [x, instagram], media: [image] });
  const planned = await schedule(post.id);
  assert.equal(planned.post.status, "scheduled");
  assert.equal(state.posts.length, 1);
  assert.deepEqual(state.posts[0].platforms.map(({ platform, accountId }) => [platform, accountId]), [["twitter", "acc-x"], ["instagram", "acc-instagram"]]);
  assert.equal(state.posts[0].scheduledFor, post.at);
  assert.equal(state.posts[0].externalId, post.id);
  const at = inMs(3 * DAY);
  const moved = await call("PATCH", `/posts/${post.id}`, { body: body({ accounts: [x], at, text: "New text" }) });
  assert.deepEqual([moved.post.at, moved.post.text, moved.post.targets.length], [at, "New text", 1]);
  assert.deepEqual([state.posts.length, state.posts[0].scheduledFor, state.posts[0].content, state.posts[0].platforms.length], [1, at, "New text", 1]);
  assert.equal((await call("DELETE", `/posts/${post.id}`, { query: { project } })).status, 409, "a scheduled post must be cancelled first");
  const cancelled = await call("POST", `/posts/${post.id}/cancel`, { body: { project } });
  assert.deepEqual([cancelled.post.status, state.posts.length, state.published], ["cancelled", 0, []]);
  assert.equal((await schedule(post.id)).status, 409);
  assert.equal((await call("PATCH", `/posts/${post.id}`, { body: body() })).status, 409);
  assert.ok(!JSON.stringify([planned, moved, app.storage()]).includes(KEY));
  assert.ok(!JSON.stringify(planned).includes("acc-x"), "Zernio's ids stay on the server");
});

test("a time that has passed or is too close never reaches Zernio", async () => {
  const { state, create, schedule, call, body } = await bench();
  for (const at of [inMs(-DAY), inMs(0), inMs(4 * MINUTE)]) {
    const reply = await schedule((await create({ at })).id);
    assert.deepEqual([reply.status, reply.code], [400, "at"]);
  }
  assert.equal((await schedule((await create({ at: null })).id)).code, "at");
  assert.equal((await schedule((await create({ at: inMs(500 * DAY) })).id)).code, "at");
  assert.deepEqual(state.requests, []);
  const post = await create();
  await schedule(post.id);
  assert.equal((await call("PATCH", `/posts/${post.id}`, { body: body({ at: inMs(-DAY) }) })).code, "at");
  assert.equal(state.posts[0].scheduledFor, post.at, "the planned post did not move");
  assert.deepEqual(state.published, []);
  for (const at of ["tomorrow", "2026-12-20T10:00", "2026-12-20T10:00:00+02:00"]) assert.equal((await call("POST", "/posts", { body: body({ at }) })).status, 400);
});

test("what is missing is said before anything is sent", async () => {
  const { state, create, schedule, telegram, x, call, body } = await bench();
  assert.equal((await schedule((await create({ accounts: [] })).id)).code, "accounts");
  assert.match((await schedule((await create({ accounts: [telegram] })).id)).error, /Link @atlas_news \(Telegram\)/);
  assert.equal((await schedule((await create({ text: "", accounts: [x] })).id)).code, "text");
  assert.equal((await call("POST", "/posts", { body: body({ media: [{ type: "image", url: "http://example.com/a.jpg" }] }) })).code, "media");
  assert.deepEqual(state.requests, []);
  const without = await bench({ connect: false });
  assert.equal((await without.schedule((await without.create()).id)).code, "not-connected");
});

test("a network's refusal is shown with its reason and the draft is kept", async () => {
  const { state, create, schedule, stored, instagram, x } = await bench();
  const post = await create({ accounts: [instagram, x], text: "a".repeat(281) });
  const { issues } = await schedule(post.id);
  assert.deepEqual(issues.map(({ label }) => label), ["Instagram", "X"]);
  assert.match(issues[0].message, /require media/);
  assert.deepEqual([writes(state), stored()[0].status], [[], "draft"]);
});

test("a lost answer never makes two posts", async () => {
  const { state, create, schedule, sync, call, body, stored } = await bench();
  const post = await create();
  state.drop = true;
  assert.equal((await schedule(post.id)).code, "unsure");
  assert.equal(state.posts.length, 1);
  assert.equal((await call("DELETE", `/posts/${post.id}`, { query: { project } })).status, 409, "it may be planned");
  await call("PATCH", `/posts/${post.id}`, { body: body({ text: "Edited since" }) });
  assert.equal((await schedule(post.id)).post.status, "scheduled");
  assert.deepEqual([state.posts.length, state.posts[0].content], [1, "Edited since"]);

  const second = await create({ text: "Second" });
  state.drop = true;
  await schedule(second.id);
  const board = await sync();
  assert.equal(board.posts.find(({ id }) => id === second.id).status, "scheduled", "the update finds it");

  const third = await create({ text: "Third" });
  state.lose = true;
  assert.equal((await schedule(third.id)).code, "unsure");
  assert.equal((await sync()).posts.find(({ id }) => id === third.id).unsure, true, "too early to say");
  stored().find(({ id }) => id === third.id).unsure -= 3 * MINUTE;
  assert.equal((await schedule(third.id)).post.status, "scheduled");
  assert.deepEqual([state.posts.length, state.published], [3, []]);
});

test("the update reads states, moves and deletions made in Zernio, and posts created there", async () => {
  const { state, create, schedule, sync, call } = await bench();
  const ids = [];
  for (const text of ["one", "two", "three", "four"]) { const { id } = await create({ text }); await schedule(id); ids.push(id); }
  const [one, two, three, four] = state.posts;
  Object.assign(one, { status: "published", platforms: [{ ...one.platforms[0], status: "published", platformPostUrl: "https://x.com/atlas_hq/status/1" }] });
  Object.assign(two, { status: "failed", platforms: [{ ...two.platforms[0], status: "failed", error: "Media could not be read" }] });
  three.scheduledFor = inMs(30 * DAY);
  state.posts.splice(state.posts.indexOf(four), 1);
  state.posts.push({ id: "outside", status: "scheduled", content: "Made in Zernio", scheduledFor: inMs(DAY), mediaItems: [], platforms: [{ platform: "twitter", accountId: "acc-x", status: "pending" }] });
  const board = await sync();
  const find = (id) => board.posts.find((post) => post.id === id);
  assert.deepEqual([find(ids[0]).status, find(ids[0]).targets[0].url], ["published", "https://x.com/atlas_hq/status/1"]);
  assert.deepEqual([find(ids[1]).status, find(ids[1]).targets[0].error], ["failed", "Media could not be read"]);
  assert.equal(find(ids[2]), undefined, "moved out of the period");
  assert.deepEqual([find(ids[3]).status, find(ids[3]).note], ["cancelled", "Deleted in Zernio."]);
  const outside = board.posts.find(({ external }) => external);
  assert.deepEqual([outside.text, outside.targets[0].handle, outside.status], ["Made in Zernio", "atlas_hq", "scheduled"]);
  assert.equal((await call("POST", `/posts/${ids[0]}/cancel`, { body: { project } })).status, 409);
  assert.equal((await call("DELETE", `/posts/${ids[0]}`, { query: { project } })).status, 409);
  assert.equal((await call("DELETE", `/posts/${ids[1]}`, { query: { project } })).ok, true);
  assert.equal((await sync()).posts.some(({ text }) => text === "two"), false, "deleted in Zernio too");
});

test("a post published in the meantime cannot be cancelled; a Zernio failure keeps the calendar", async () => {
  const { state, create, schedule, sync, call } = await bench();
  const post = await create();
  await schedule(post.id);
  state.posts[0].status = "published";
  const reply = await call("POST", `/posts/${post.id}/cancel`, { body: { project } });
  assert.deepEqual([reply.status, reply.code], [409, "published"]);
  state.posts[0].status = "scheduled";
  state.status = 500;
  assert.equal((await call("POST", `/posts/${post.id}/cancel`, { body: { project } })).status, 502);
  const board = await sync();
  assert.deepEqual([board.posts[0].status, /last known state/.test(board.error)], ["scheduled", true]);
  assert.ok(!JSON.stringify(board).includes("internal detail"));
});

test("TikTok: the inbox unless the user agrees to publish directly", async () => {
  const state = { accounts: [{ id: "acc-tiktok", platform: "tiktok", profileId: "profile-1", username: "atlas", status: "connected" }] };
  const { call, create, schedule } = await bench({ state });
  const { accounts } = await call("POST", "/accounts", { body: { project, items: [{ network: "tiktok", handle: "atlas", links: { zernio: "acc-tiktok" } }] } });
  const tiktok = accounts.find(({ network }) => network === "tiktok").id;
  const video = { type: "video", url: "https://cdn.example.com/a.mp4" };
  await schedule((await create({ accounts: [tiktok], media: [video] })).id);
  assert.deepEqual(state.posts[0].platforms[0].platformOptions, { draft: true });
  const direct = await create({ accounts: [tiktok], media: [video], options: { tiktok: "public" } });
  assert.equal((await schedule(direct.id)).code, "consent");
  await schedule(direct.id, { consent: true });
  assert.deepEqual(state.posts[1].platforms[0].platformOptions, { privacyLevel: "PUBLIC_TO_EVERYONE", contentPreviewConfirmed: true, expressConsentGiven: true });
});

test("another project and another Noyau account do not see the posts", async () => {
  const { app, create, call } = await bench();
  const post = await create();
  const other = { project: "project-xyz-0a1b2c", ...period };
  assert.deepEqual((await call("GET", "/calendar", { query: other })).posts, []);
  assert.deepEqual((await app.route("GET", "/calendar", { query: { project, ...period }, as: "sam" })).body.posts, []);
  assert.equal((await call("POST", `/posts/${post.id}/schedule`, { body: { project: other.project } })).status, 404);
  assert.equal((await call("GET", "/calendar", { query: { project, from: inMs(-200 * DAY), to: inMs(200 * DAY) } })).status, 400);
});

test("requests at the same time keep every post and send each one once", async () => {
  const { state, create, schedule, stored } = await bench();
  const created = await Promise.all(Array.from({ length: 8 }, (_, index) => create({ text: `Post ${index}` })));
  assert.equal(stored().length, 8);
  await Promise.all([schedule(created[0].id), schedule(created[0].id), schedule(created[1].id)]);
  assert.deepEqual([state.posts.length, state.published], [2, []]);
});
