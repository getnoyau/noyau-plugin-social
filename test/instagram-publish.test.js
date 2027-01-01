import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { forgetRights } from "../lib/providers/publish-right.js";
import { watchPosts } from "../lib/watch.js";
import { answerService, KEYS, metaError } from "./fake-services.js";
import { fakeFetch, KEY } from "./fake-zernio.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const HOUR = 3_600_000;
const MINUTE = 60_000;
const DUE = 2 * HOUR + MINUTE;
const at = (ms) => new Date(Date.now() + ms).toISOString();
const PHOTO = { type: "image", url: "https://cdn.example.com/beach.jpg" };
const CLIP = { type: "video", url: "https://cdn.example.com/clip.mp4" };
const REEL = { type: "video", file: "Posts/reel.mp4", name: "reel.mp4" };
const TOKENS = { unified: KEYS["instagram-unified"], "unified-eab": KEYS["instagram-unified-eab"], login: KEYS.instagram };

async function bench({ state = {}, token = "unified", fetch: broken = null, projectFiles = [{ projectId: project, name: REEL.file, type: "video/mp4", size: 60_000_000 }], handles = ["atlas.app"] } = {}) {
  state.requests ||= [];
  state.publishes ??= true;
  const notices = [];
  const zernio = fakeFetch(state);
  const app = testPlugin({ ...plugin, routes: { ...plugin.routes, "POST /watch": async ({ body }, ctx) => { await watchPosts(ctx, body.now); return { ok: true }; }, "POST /unlearn": (_request, ctx) => forgetRights(ctx, "instagram").then(() => ({ ok: true })) } }, {
    permissions, accountSchedules: ["snapshots", "posts"], projectFiles, web: async () => ({ status: 200, text: "" }),
    noyau: { notify: (notice) => { notices.push(notice); return { sent: true }; }, projects: { links: () => ({ links: [], truncated: false }), files: () => ({ files: projectFiles, next: null }) } },
    fetch: async (url, init) => {
      assert.ok(!Object.values(KEYS).some((key) => String(url).includes(key)), "a token never goes in an address");
      const failed = await broken?.(new URL(url), init, state);
      if (failed) throw failed;
      const reply = answerService(new URL(url), init.headers, state, init);
      return reply ? new Response(JSON.stringify(reply.body), { status: reply.status }) : zernio(url, init);
    },
  });
  const call = async (method, path, options) => { const { status, body } = await app.route(method, path, options); return status === 200 ? body : { status, ...body }; };
  const key = (value = TOKENS[token]) => call("PUT", "/connections/instagram", { body: { key: value } });
  const service = async () => (await call("GET", "/connections", { query: { project } })).services.find(({ id }) => id === "instagram");
  await key();
  const ids = { "atlas.app": "178400001", "atlas.two": "178400002" };
  const { accounts } = await call("POST", "/accounts", { body: { project, items: handles.map((handle) => ({ network: "instagram", handle, links: { instagram: ids[handle] } })) } });
  const all = accounts.map(({ id }) => id);
  const create = async (change) => (await call("POST", "/posts", { body: { project, text: "Hello #launch", accounts: all, media: [PHOTO], at: at(2 * HOUR), ...change } })).post;
  const schedule = (id) => call("POST", `/posts/${id}/schedule`, { body: { project } });
  const plan = async (change) => { const { id } = await create(change); const reply = await schedule(id); assert.equal(reply.post?.status, "scheduled", JSON.stringify(reply)); return reply.post; };
  const later = async (ms) => assert.equal((await app.route("POST", "/watch", { body: { now: Date.now() + ms } })).status, 200);
  const get = async (id) => (await call("GET", `/posts/${id}`, { query: { project } })).post;
  return { app, state, call, key, service, all, create, schedule, plan, later, get, notices, sent: () => state.instagramPosts || [], containers: () => state.containers || [] };
}
const issue = (reply) => reply.issues?.[0].message || reply.error || JSON.stringify(reply);

for (const token of ["unified", "unified-eab", "login"]) {
  test(`a photo, with a key of ${token} login: nothing before its time, then published once`, async () => {
    const { plan, later, get, sent, containers, notices } = await bench({ token });
    const { id } = await plan();
    await later(HOUR);
    assert.equal(containers().length, 0, "nothing is prepared an hour ahead");
    await later(2 * HOUR - 10 * MINUTE);
    assert.deepEqual([containers().length, sent().length], [1, 0], "prepared ahead, not published");
    await later(DUE);
    await later(DUE + MINUTE);
    assert.deepEqual([containers().length, sent().length], [1, 1]);
    const { image_url: image, caption, account } = sent()[0];
    assert.deepEqual([image, caption, account], [PHOTO.url, "Hello #launch", "178400001"]);
    const post = await get(id);
    assert.deepEqual([post.status, post.targets[0].url, post.targets[0].error, notices.length], ["published", "https://www.instagram.com/p/made-9501/", null, 0]);
  });
}

for (const token of ["unified", "unified-eab"]) test(`a reel of the project's files, with a key of ${token} login: planned by its name for any date, sent to Instagram near its time`, async () => {
  const { plan, later, get, sent, containers } = await bench({ token });
  const { id, media } = await plan({ media: [REEL], at: at(240 * HOUR) });
  assert.deepEqual(media.map(({ file, url }) => [file, url]), [[REEL.file, undefined]]);
  await later(100 * HOUR);
  assert.equal(containers().length, 0);
  await later(240 * HOUR + MINUTE);
  const [reel] = sent();
  assert.deepEqual([reel.media_type, reel.upload_type, reel.caption, reel.file, reel.video_url], ["REELS", "resumable", "Hello #launch", 60_000_000, undefined]);
  const post = await get(id);
  assert.deepEqual([post.status, post.media[0].name], ["published", "reel.mp4"]);
});

test("a carousel: each part, then the whole with the text", async () => {
  const { plan, later, sent, containers } = await bench();
  await plan({ media: [PHOTO, REEL, CLIP] });
  await later(DUE);
  assert.deepEqual(containers().map(({ media_type: type = "IMAGE", is_carousel_item: part, caption }) => [type, part, caption]), [["IMAGE", "true", undefined], ["VIDEO", "true", undefined], ["VIDEO", "true", undefined], ["CAROUSEL", undefined, "Hello #launch"]]);
  assert.deepEqual([sent().length, sent()[0].children], [1, "9000,9001,9002"]);
});

test("with a key of Instagram Login, a video needs a public address, and is published from there", async () => {
  const { create, schedule, plan, later, sent } = await bench({ token: "login" });
  assert.match(issue(await schedule((await create({ media: [REEL] })).id)), /only takes a video from a public address/);
  await plan({ media: [CLIP] });
  await later(DUE);
  assert.deepEqual([sent()[0].media_type, sent()[0].video_url], ["REELS", CLIP.url]);
});

test("a key that only reads: its figures stay, and publishing is refused in clear words", async () => {
  for (const token of ["unified", "login"]) {
    const { service, create, schedule, call, containers } = await bench({ state: { publishes: false }, token });
    const { can, accounts, note, connected } = await service();
    assert.deepEqual([connected, can, accounts[0].publishes], [true, ["stats", "posts", "insights"], false]);
    assert.match(note, /^This key only reads figures\. To publish/);
    assert.match(issue(await schedule((await create()).id)), /key of @atlas\.app only reads figures/);
    const board = await call("GET", "/calendar", { query: { project, from: at(0), to: at(24 * HOUR) } });
    assert.deepEqual([board.connected, board.accounts[0].linked], [false, false]);
    assert.equal(containers().length, 0);
  }
});

test("a key that publishes says so; one that could not be asked is not known, and is not called read only", async () => {
  const { service, state, key, call } = await bench();
  const known = await service();
  assert.deepEqual([known.can, known.accounts[0].publishes], [["stats", "publish", "posts", "insights"], true]);
  assert.match(known.note, /This key can publish\. While your Meta app is in Development mode, only people with a role on it see the posts\./);
  state.limitDown = true;
  await key();
  const unknown = await service();
  assert.deepEqual([unknown.can, unknown.accounts[0].publishes], [["stats", "publish", "posts", "insights"], null]);
  assert.match(unknown.note, /does not know yet/);
  // An unknown right does not close the calendar.
  assert.equal((await call("GET", "/calendar", { query: { project, from: at(0), to: at(24 * HOUR) } })).connected, true);
});

test("a key saved before this version is asked by the calendar whether it can publish", async () => {
  const { app, call } = await bench();
  await app.route("POST", "/unlearn");
  const window = { project, from: at(0), to: at(24 * HOUR) };
  assert.equal((await call("GET", "/calendar", { query: window })).connected, false);
  const { connected, accounts } = await call("POST", "/calendar/sync", { body: window });
  assert.deepEqual([connected, accounts[0].linked, accounts[0].late], [true, true, true]);
});

test("the right to publish is lost after planning: said at its time, nothing published", async () => {
  const { state, plan, later, get, sent, notices } = await bench();
  const { id } = await plan();
  state.publishes = false;
  await later(DUE);
  const post = await get(id);
  assert.equal(post.status, "failed");
  assert.match(post.targets[0].error, /lacks instagram_content_publish/);
  assert.deepEqual([sent().length, notices.length], [0, 1]);
});

test("still being prepared: waits for the next run, without a second container", async () => {
  const { state, plan, later, get, sent, containers } = await bench({ state: { containerStates: ["IN_PROGRESS"] } });
  const { id } = await plan();
  await later(2 * HOUR - 16 * MINUTE);
  await later(2 * HOUR - 2 * MINUTE);
  assert.deepEqual([containers().length, sent().length, (await get(id)).status], [1, 0, "scheduled"]);
  state.containerStates = ["FINISHED"];
  await later(DUE);
  assert.deepEqual([containers().length, sent().length], [1, 1]);
});

test("at its time, the state is read once a minute until the post is ready", async (t) => {
  const { plan, later, sent, state } = await bench({ state: { containerStates: ["IN_PROGRESS", "IN_PROGRESS", "FINISHED"] } });
  await plan();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let isDone = false;
  const run = later(DUE).then(() => { isDone = true; });
  let minutes = 0;
  while (!isDone && minutes < 10) {
    for (let turn = 0; turn < 20 && !isDone; turn += 1) await new Promise((resolve) => { setImmediate(resolve); });
    if (!isDone) { t.mock.timers.tick(MINUTE); minutes += 1; }
  }
  await run;
  assert.deepEqual([sent().length, minutes], [1, 2]);
  assert.equal(state.asked.filter((line) => /status_code/.test(line)).length, 3);
});

test("a container that failed or ended is made once more; a file Instagram cannot take is said at once", async () => {
  for (const [states, made, status, reason] of [
    [[["ERROR", "Error: 2207053"], "FINISHED"], 2, "published", null],
    [["EXPIRED", "FINISHED"], 2, "published", null],
    [[["ERROR", "Error: 2207053"]], 2, "failed", /could not prepare the files/],
    [[["ERROR", "Error: 2207026"]], 1, "failed", /MP4 or MOV/],
    [[["ERROR", "Error: 2207052"]], 2, "failed", /could not read a file of this post at its address/],
  ]) {
    const { plan, later, get, containers, sent } = await bench({ state: { containerStates: states } });
    const { id } = await plan();
    await later(DUE);
    const post = await get(id);
    assert.deepEqual([containers().length, post.status, sent().length], [made, status, status === "published" ? 1 : 0]);
    if (reason) assert.match(post.targets[0].error, reason);
  }
});

test("a file refused ahead of its time is not reported before it, nor sent again", async () => {
  const { plan, later, get, containers, notices } = await bench({ state: { containerStates: [["ERROR", "Error: 2207026"]] } });
  const { id } = await plan();
  await later(2 * HOUR - 10 * MINUTE);
  assert.deepEqual([(await get(id)).status, notices.length], ["scheduled", 0]);
  await later(DUE);
  assert.deepEqual([(await get(id)).status, containers().length, notices.length], ["failed", 1, 1]);
});

test("the limit of the day: waits and publishes when it allows, or says why it is too late", async () => {
  const { state, plan, later, get, sent } = await bench({ state: { quotaUsed: 25 } });
  const { id } = await plan();
  await later(DUE);
  assert.deepEqual([(await get(id)).status, sent().length], ["scheduled", 0]);
  state.quotaUsed = 24;
  await later(DUE + 15 * MINUTE);
  assert.deepEqual([(await get(id)).status, sent().length], ["published", 1]);
  state.quotaUsed = 25;
  const late = await plan();
  await later(DUE);
  await later(9 * HOUR);
  assert.match((await get(late.id)).targets[0].error, /limit is reached: 25 of 25 posts in 24 hours\. Noyau could not publish it at its time/);
  assert.equal(sent().length, 1);
});

test("Meta refuses for the limit when it publishes: tried again later", async () => {
  const { state, plan, later, get, sent } = await bench({ state: { publishAnswer: metaError(9, 400, 2207042) } });
  const { id } = await plan();
  await later(DUE);
  assert.equal((await get(id)).status, "scheduled");
  state.publishAnswer = null;
  await later(DUE + 15 * MINUTE);
  assert.deepEqual([(await get(id)).status, sent().length], ["published", 1]);
});

const asksToPublish = (state) => (state.asked || []).filter((line) => line.endsWith("/media_publish")).length;

test("no clear answer after publishing: the container is read, and the post is never sent again", async () => {
  const arrived = await bench({ state: { publishLost: true } });
  const first = await arrived.plan();
  await arrived.later(DUE);
  await arrived.later(DUE + 15 * MINUTE);
  assert.deepEqual([(await arrived.get(first.id)).status, arrived.sent().length, asksToPublish(arrived.state)], ["published", 1, 1]);

  let tries = 0;
  const cases = { "no answer": { fetch: (url) => (url.pathname.endsWith("/media_publish") ? (tries += 1, new Error("socket hang up")) : null) }, "a failure of Meta": { state: { publishAnswer: metaError(2, 500) } }, "a failure of Meta told as a refusal": { state: { publishAnswer: metaError(-1, 400, 2207001) } }, "an answer without the post": { state: { publishAnswer: { status: 200, body: {} } } } };
  for (const [name, options] of Object.entries(cases)) {
    tries = 0;
    const { plan, later, get, state, notices } = await bench(options);
    const { id } = await plan();
    for (const minutes of [1, 16, 31]) await later(2 * HOUR + minutes * MINUTE);
    assert.equal(tries + asksToPublish(state), 1, name);
    const post = await get(id);
    assert.equal(post.status, "failed", name);
    assert.match(post.targets[0].error, /did not confirm this post\. Look at the account/);
    assert.equal(notices.length, 1);
  }
});

test("two checks at the same time publish once", async () => {
  const { plan, later, sent, state } = await bench();
  await plan();
  await Promise.all([later(DUE), later(DUE)]);
  assert.deepEqual([sent().length, asksToPublish(state)], [1, 1]);
});

test("changed after Instagram prepared it: only the last words are published", async () => {
  const { call, plan, later, sent, containers, all } = await bench();
  const { id } = await plan();
  await later(2 * HOUR - 10 * MINUTE);
  assert.equal(containers().length, 1);
  await call("PATCH", `/posts/${id}`, { body: { project, text: "Better", accounts: all, media: [PHOTO], at: at(2 * HOUR) } });
  await later(DUE);
  assert.deepEqual(sent().map(({ caption }) => caption), ["Better"]);
  const dropped = await plan({ text: "No" });
  await call("POST", `/posts/${dropped.id}/cancel`, { body: { project } });
  await later(DUE);
  assert.equal(sent().length, 1);
});

test("changed while Instagram is preparing it: the old words are never published", async () => {
  let edit = null;
  const { call, plan, later, get, sent, all } = await bench({ fetch: async (url) => { if (url.pathname.endsWith("/media") && edit) { const work = edit; edit = null; await work(); } } });
  const { id } = await plan();
  edit = () => call("PATCH", `/posts/${id}`, { body: { project, text: "Better", accounts: all, media: [PHOTO], at: at(2 * HOUR) } });
  await later(DUE);
  assert.deepEqual([sent().length, (await get(id)).status], [0, "scheduled"]);
  await later(DUE + 15 * MINUTE);
  assert.deepEqual(sent().map(({ caption }) => caption), ["Better"]);
});

test("the account is not one of the key any more: said, and nothing goes to another account", async () => {
  const { state, plan, later, get, sent, containers } = await bench();
  const { id } = await plan();
  state.unified = { accounts: [{ id: "178400009", username: "someone.else" }] };
  await later(DUE);
  assert.match((await get(id)).targets[0].error, /no longer gives access to this account/);
  assert.deepEqual([sent().length, containers().length], [0, 0]);
});

test("two accounts of one key: one post each, with its own container", async () => {
  const { plan, later, get, sent } = await bench({ state: { unified: { accounts: [{ id: "178400001", username: "atlas.app" }, { id: "178400002", username: "atlas.two" }] } }, handles: ["atlas.app", "atlas.two"] });
  const { id } = await plan();
  await later(DUE);
  assert.deepEqual(sent().map(({ account }) => account), ["178400001", "178400002"]);
  assert.deepEqual((await get(id)).targets.map(({ status }) => status), ["published", "published"]);
});

test("the key ended: said at its time. Meta away: tried again", async () => {
  const { state, plan, later, get, sent } = await bench();
  const { id } = await plan();
  state.down = "facebook";
  await later(DUE);
  assert.equal((await get(id)).status, "scheduled");
  state.down = null;
  state.unifiedEnded = true;
  await later(DUE + 15 * MINUTE);
  assert.match((await get(id)).targets[0].error, /refused the access token/);
  assert.equal(sent().length, 0);
});

test("the video: gone from the project, refused, or not received this time", async () => {
  const gone = await bench({ projectFiles: [] });
  const lost = await gone.plan({ media: [REEL] });
  await gone.later(DUE);
  assert.match((await gone.get(lost.id)).targets[0].error, /no longer in the project's files/);

  const refused = await bench({ state: { uploadAnswer: { status: 400, body: { debug_info: { retriable: false, type: "ProcessingFailedError", message: "private words" } } } } });
  const bad = await refused.plan({ media: [REEL] });
  await refused.later(DUE);
  assert.match((await refused.get(bad.id)).targets[0].error, /refused this video/);

  const { state, plan, later, get, sent } = await bench({ state: { uploadAnswer: { status: 500, body: {} } } });
  const { id } = await plan({ media: [REEL] });
  await later(DUE);
  assert.equal((await get(id)).status, "scheduled");
  state.uploadAnswer = null;
  await later(DUE + 15 * MINUTE);
  assert.deepEqual([(await get(id)).status, sent().length], ["published", 1]);
});

test("published without its text: said on the post", async () => {
  const { plan, later, get, notices } = await bench({ state: { configIssue: "CAPTION_NOT_ATTACHED" } });
  const { id } = await plan();
  await later(DUE);
  const { status, targets } = await get(id);
  assert.deepEqual([status, notices.length], ["published", 0]);
  assert.match(targets[0].error, /published it without its text/);
});

test("reasons given before planning", async () => {
  const { create, schedule } = await bench();
  for (const [change, expected] of [
    [{ media: [] }, /needs a photo or a video/],
    [{ text: "a".repeat(2201) }, /longer than 2,200/],
    [{ text: Array.from({ length: 31 }, (_, index) => `#tag${index}`).join(" ") }, /30 hashtags/],
    [{ text: Array.from({ length: 21 }, (_, index) => `@name${index}`).join(" ") }, /20 mentions/],
    [{ media: [{ type: "image", file: "Posts/cover.jpg", name: "cover.jpg" }] }, /only takes a photo from a public address/],
    [{ media: [{ type: "image", url: "https://cdn.example.com/a.png" }] }, /only takes JPEG/],
    [{ media: [{ type: "gif", url: "https://cdn.example.com/a.gif" }] }, /not GIFs/],
    [{ media: [{ type: "video", url: "https://cdn.example.com/a.webm" }] }, /MP4 and MOV/],
    [{ media: [{ type: "image", url: "https://api.linkedin.com/v2/assets/A1#urn:li:person:p" }] }, /sent to LinkedIn/],
  ]) assert.match(issue(await schedule((await create(change)).id)), expected);
});

test("a file from the device: said when it is picked, also when LinkedIn could store it", async () => {
  const { call, all, state } = await bench();
  const pick = () => call("POST", "/media", { body: { project, accounts: all, file: "any" } });
  assert.match((await pick()).error, /^Instagram cannot take a file from this device directly\. Put it in this project's Files/);
  await call("PUT", "/connections/linkedin", { body: { key: KEYS.linkedin } });
  assert.match((await pick()).error, /^Instagram cannot take a file/);
  const { accounts } = await call("GET", "/calendar", { query: { project, from: at(0), to: at(24 * HOUR) } });
  assert.match(accounts[0].filesNote, /^Instagram cannot take a file/);
  assert.equal(state.linkedinFiles, undefined);
});

test("next to Zernio: Zernio keeps publishing until the user chooses Instagram, and a photo then uses its storage", async () => {
  const { state, call, all, create, schedule, plan, later, sent } = await bench();
  await call("PUT", "/connections/zernio", { body: { key: KEY } });
  await call("PATCH", `/accounts/${all[0]}`, { body: { project, network: "instagram", handle: "atlas.app", links: { zernio: "acc-instagram", instagram: "178400001" } } });
  const first = await plan();
  assert.equal(first.service, "Zernio");
  await call("PATCH", `/accounts/${all[0]}`, { body: { project, network: "instagram", handle: "atlas.app", prefer: { publish: "instagram" } } });
  const reply = await schedule((await create({ media: [{ type: "image", file: "Posts/cover.jpg", name: "cover.jpg" }] })).id);
  assert.equal(reply.unsent, true, "the page sends it to the service that stores files");
  assert.equal((await plan()).service, "Instagram");
  await later(DUE);
  assert.deepEqual([sent().length, state.posts?.length], [1, 1]);
});

test("neither the token nor Meta's own words leave the server", async () => {
  const { app, state, service, plan, later, get, notices } = await bench({ state: { publishAnswer: metaError(100, 400) } });
  const { id } = await plan();
  await later(DUE);
  const post = await get(id);
  assert.match(post.targets[0].error, /refused this post/);
  assert.ok(!JSON.stringify([post, notices, await service(), app.storage()]).match(/private words|EA[AB]fake/));
  assert.ok(state.asked.length > 0);
});
