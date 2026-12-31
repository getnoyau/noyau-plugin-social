import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { watchPosts } from "../lib/watch.js";
import { answerService, KEYS, metaError, THREADS_ID } from "./fake-services.js";
import { fakeFetch } from "./fake-zernio.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DUE = 2 * HOUR + MINUTE;
const at = (ms) => new Date(Date.now() + ms).toISOString();
const PHOTO = { type: "image", url: "https://cdn.example.com/beach.jpg" };
const CLIP = { type: "video", url: "https://cdn.example.com/clip.mp4" };
const ITSELF = /^https:\/\/graph\.threads\.com\/v1\.0\/debug_token\?input_token=[^&]*$/;

async function bench(state = {}) {
  state.requests ||= [];
  const notices = [];
  const zernio = fakeFetch(state);
  const app = testPlugin({ ...plugin, routes: { ...plugin.routes, "POST /watch": async ({ body }, ctx) => { await watchPosts(ctx, body.now); return { ok: true }; } } }, {
    permissions, accountSchedules: ["snapshots", "posts"], web: async () => ({ status: 200, text: "" }),
    noyau: { notify: (notice) => { notices.push(notice); return { sent: true }; }, projects: { links: () => ({ links: [], truncated: false }) } },
    fetch: async (url, init) => {
      assert.ok(!Object.values(KEYS).some((key) => String(url).replace(ITSELF, "").includes(key)), "a token never goes in an address");
      const failed = await state.broken?.(new URL(url), init);
      if (failed) throw failed;
      const reply = answerService(new URL(url), init.headers, state, init);
      return reply ? new Response(JSON.stringify(reply.body), { status: reply.status }) : zernio(url, init);
    },
  });
  const call = async (method, path, options) => { const { status, body } = await app.route(method, path, options); return status === 200 ? body : { status, ...body }; };
  await call("PUT", "/connections/threads", { body: { key: KEYS.threads } });
  const { accounts } = await call("POST", "/accounts", { body: { project, items: [{ network: "threads", handle: "atlas.app", links: { threads: THREADS_ID } }] } });
  const create = async (change) => (await call("POST", "/posts", { body: { project, text: "Hello Threads", accounts: accounts.map(({ id }) => id), media: [], at: at(2 * HOUR), ...change } })).post;
  const schedule = (id) => call("POST", `/posts/${id}/schedule`, { body: { project } });
  const plan = async (change) => { const { id } = await create(change); const reply = await schedule(id); assert.equal(reply.post?.status, "scheduled", JSON.stringify(reply)); return reply.post; };
  const later = async (ms) => assert.equal((await app.route("POST", "/watch", { body: { now: Date.now() + ms } })).status, 200);
  const get = async (id) => (await call("GET", `/posts/${id}`, { query: { project } })).post;
  return { app, state, call, all: accounts.map(({ id }) => id), create, schedule, plan, later, get, notices, sent: () => state.threadsPosts || [], tries: () => (state.threadsTries || []).length, containers: () => state.threadsContainers || [] };
}
const issue = (reply) => reply.issues?.[0].message || reply.error || JSON.stringify(reply);

test("a text: nothing before its time, then published once", async () => {
  const { plan, later, get, sent, tries, containers, notices } = await bench();
  const { id } = await plan();
  await later(HOUR);
  assert.equal(containers().length, 0, "nothing is prepared an hour ahead");
  await later(2 * HOUR - 10 * MINUTE);
  assert.deepEqual([containers().length, sent().length], [1, 0], "prepared ahead, not published");
  await later(DUE);
  await later(DUE + MINUTE);
  assert.deepEqual([containers().length, sent().length, tries()], [1, 1, 1]);
  assert.deepEqual([sent()[0].media_type, sent()[0].text], ["TEXT", "Hello Threads"]);
  const post = await get(id);
  assert.deepEqual([post.status, post.targets[0].url, post.targets[0].error, notices.length], ["published", "https://www.threads.com/@atlas.app/post/made-9700", null, 0]);
});

test("a photo, a video, and a carousel: each part, then the whole with the text", async () => {
  for (const [file, kind, field] of [[PHOTO, "IMAGE", "image_url"], [CLIP, "VIDEO", "video_url"]]) {
    const { plan, later, sent } = await bench();
    await plan({ media: [file] });
    await later(DUE);
    assert.deepEqual([sent().length, sent()[0].media_type, sent()[0][field], sent()[0].text], [1, kind, file.url, "Hello Threads"]);
  }
  const { plan, later, sent, containers } = await bench();
  await plan({ media: [PHOTO, CLIP] });
  await later(DUE);
  assert.deepEqual(containers().map(({ media_type: type, is_carousel_item: part, text }) => [type, part, text]), [["IMAGE", "true", undefined], ["VIDEO", "true", undefined], ["CAROUSEL", undefined, "Hello Threads"]]);
  assert.deepEqual([sent().length, sent()[0].children], [1, "9600,9601"]);
});

test("the answer is lost after publishing: the container is read, and the post is never sent again", async () => {
  const arrived = await bench({ threadsLost: true });
  const first = await arrived.plan();
  await arrived.later(DUE);
  await arrived.later(DUE + HOUR);
  assert.deepEqual([(await arrived.get(first.id)).status, arrived.sent().length, arrived.tries()], ["published", 1, 1]);

  const unknown = await bench({ threadsAnswer: { status: 503, body: {} } });
  const second = await unknown.plan();
  await unknown.later(DUE);
  await unknown.later(DUE + HOUR);
  const post = await unknown.get(second.id);
  assert.deepEqual([post.status, unknown.tries()], ["failed", 1]);
  assert.match(post.targets[0].error, /did not confirm this post\. Look at the account/);
});

test("the network cut in the middle of the publishing request: one try only", async () => {
  const state = { broken: (url) => (url.pathname.endsWith("/threads_publish") ? (state.cut = (state.cut || 0) + 1, new Error("socket hang up")) : null) };
  const { plan, later, get } = await bench(state);
  const { id } = await plan();
  await later(DUE);
  await later(DUE + HOUR);
  assert.deepEqual([(await get(id)).status, state.cut], ["failed", 1]);
});

test("two checks at the same time publish once", async () => {
  const { plan, later, sent, tries } = await bench();
  await plan();
  await Promise.all([later(DUE), later(DUE)]);
  await later(DUE + MINUTE);
  assert.deepEqual([sent().length, tries()], [1, 1]);
});

test("changed after Threads prepared it: only the last words are published", async () => {
  const { call, all, plan, later, sent, containers } = await bench();
  const { id } = await plan();
  await later(2 * HOUR - 10 * MINUTE);
  assert.equal(containers().length, 1);
  const changed = await call("PATCH", `/posts/${id}`, { body: { project, text: "New words", accounts: all, media: [], at: at(2 * HOUR) } });
  assert.ok(!changed.error, JSON.stringify(changed));
  await later(DUE);
  assert.deepEqual(sent().map(({ text }) => text), ["New words"]);
});

test("still being prepared: waits for the next run, without a second container", async () => {
  const { state, plan, later, get, sent, containers } = await bench({ threadsStates: ["IN_PROGRESS"] });
  const { id } = await plan({ media: [CLIP] });
  await later(2 * HOUR - 10 * MINUTE);
  await later(2 * HOUR - 5 * MINUTE);
  assert.deepEqual([(await get(id)).status, sent().length, containers().length], ["scheduled", 0, 1]);
  state.threadsStates = ["FINISHED"];
  await later(DUE);
  assert.deepEqual([(await get(id)).status, sent().length, containers().length], ["published", 1, 1]);
});

test("a container that failed is made once more; a file Threads cannot take is said at once", async () => {
  const again = await bench({ threadsStates: ["ERROR", "FINISHED"] });
  await again.plan({ media: [CLIP] });
  await again.later(DUE);
  assert.deepEqual([again.containers().length, again.sent().length], [2, 1]);
  for (const [reason, count, words] of [["INVALID_DURATION", 1, /5 minutes at most/], ["UNKNOWN", 2, /could not prepare this post/]]) {
    const { plan, later, get, sent, containers } = await bench({ threadsStates: [["ERROR", reason]] });
    const { id } = await plan({ media: [CLIP] });
    await later(DUE);
    const post = await get(id);
    assert.deepEqual([post.status, sent().length, containers().length], ["failed", 0, count]);
    assert.match(post.targets[0].error, words);
  }
});

test("a key without the right to publish: refused before planning, and at the time when the right was lost", async () => {
  const reads = await bench({ threadsScopes: ["threads_basic", "threads_manage_insights"] });
  assert.match(issue(await reads.schedule((await reads.create()).id)), /only reads figures/);
  const { state, plan, later, get, sent, notices } = await bench();
  const { id } = await plan();
  state.threadsScopes = ["threads_basic", "threads_manage_insights"];
  await later(DUE);
  const post = await get(id);
  assert.equal(post.status, "failed");
  assert.match(post.targets[0].error, /lacks threads_content_publish/);
  assert.deepEqual([sent().length, notices.length], [0, 1]);
});

test("the limit of the day: waits, and publishes when it allows", async () => {
  const { state, plan, later, get, sent } = await bench({ quotaUsed: 250 });
  const { id } = await plan();
  await later(DUE);
  assert.deepEqual([(await get(id)).status, sent().length], ["scheduled", 0]);
  state.quotaUsed = 3;
  await later(DUE + HOUR);
  assert.deepEqual([(await get(id)).status, sent().length], ["published", 1]);
});

test("the key now belongs to another account: said, and nothing is published", async () => {
  const { state, plan, later, get, sent, containers } = await bench();
  const { id } = await plan();
  state.threadsId = "17841400000000000002";
  await later(DUE);
  const post = await get(id);
  assert.equal(post.status, "failed");
  assert.match(post.targets[0].error, /no longer gives access to this account/);
  assert.deepEqual([sent().length, containers().length], [0, 0]);
});

test("Meta refuses, or the key ended: said without Meta's own words", async () => {
  for (const [answer, words] of [[metaError(100), /refused this post/], [metaError(190, 401), /refused the access token/]]) {
    const { state, plan, later, get, sent } = await bench({ threadsRefused: answer });
    const { id } = await plan();
    await later(DUE);
    const post = await get(id);
    assert.match(post.targets[0].error, words);
    assert.ok(!JSON.stringify([post, state.requests]).includes("private words"));
    assert.equal(sent().length, 0);
  }
});

test("reasons given before planning", async () => {
  const { create, schedule, plan } = await bench();
  const link = "https://example.com/a ";
  for (const [change, words] of [
    [{ text: "a".repeat(501) }, /too long for Threads/],
    [{ text: "\u{1F600}".repeat(126) }, /an emoji counts for several/],
    [{ text: link.repeat(6) }, /5 links at most/],
    [{ media: [{ type: "gif", url: "https://cdn.example.com/a.gif" }] }, /not GIFs/],
    [{ media: [{ type: "image", url: "https://cdn.example.com/a.webp" }] }, /JPEG and PNG/],
    [{ media: [{ type: "video", url: "https://cdn.example.com/a.webm" }] }, /MP4 and MOV/],
  ]) assert.match(issue(await schedule((await create(change)).id)), words);
  await plan({ text: "a".repeat(500) });
  await plan({ text: "\u{1F600}".repeat(125) });
  await plan({ text: link.repeat(5) });
});
