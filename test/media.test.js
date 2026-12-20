import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { thumbId } from "../lib/thumbs.js";
import { failureNotice } from "../lib/watch.js";
import { fakeFetch, KEY } from "./fake-zernio.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const HOUR = 3_600_000;
const inMs = (ms) => new Date(Date.now() + ms).toISOString();
const preview = `data:image/webp;base64,${Buffer.from("preview").toString("base64")}`;
const FILES = [
  { id: "file-photo", name: "beach.jpg", type: "image/jpeg", size: 2_000_000 },
  { id: "file-video", name: "clip.mp4", type: "video/mp4", size: 60_000_000 },
  { id: "file-other", name: "sam.jpg", type: "image/jpeg", size: 1000, profile: "sam" },
];

async function bench({ state = {}, connect = true, allowed = permissions } = {}) {
  Object.assign(state, { requests: [], posts: [], published: [], files: FILES, accounts: [
    { id: "acc-instagram", platform: "instagram", username: "atlas.app", displayName: "Atlas", profilePicture: "https://scontent-a.cdninstagram.com/v/me.jpg?sig=1", status: "connected" },
    { id: "acc-tiktok", platform: "tiktok", username: "atlas", displayName: "Atlas TikTok", status: "connected" },
    { id: "acc-x", platform: "twitter", username: "atlas_hq", status: "connected" },
  ] });
  const notices = [];
  const images = [];
  const app = testPlugin(plugin, {
    permissions: allowed, accountSchedules: ["snapshots", "posts"], files: FILES, fetch: fakeFetch(state), web: async () => ({ status: 200, text: "" }),
    thumbnail: async (url, options) => { images.push([url, options]); if (url.includes("broken")) throw new Error("unreadable"); return { dataUrl: preview }; },
    noyau: { notify: (notice) => { notices.push(notice); return { sent: true }; }, projects: { links: () => ({ links: [], truncated: false }) } },
  });
  const call = async (method, path, options) => { const { status, body } = await app.route(method, path, options); return status === 200 ? body : { status, ...body }; };
  if (connect) await call("PUT", "/connections/zernio", { body: { key: KEY } });
  const { accounts } = await call("POST", "/accounts", { body: { project, items: [{ network: "instagram", handle: "atlas.app", links: { zernio: "acc-instagram" } }, { network: "tiktok", handle: "atlas", links: { zernio: "acc-tiktok" } }, { network: "x", handle: "atlas_hq", links: { zernio: "acc-x" } }] } });
  const [instagram, tiktok, x] = accounts.map(({ id }) => id);
  const create = async (change) => (await call("POST", "/posts", { body: { project, text: "Hello", accounts: [instagram], media: [{ type: "image", url: "https://media.zernio.com/temp/a.jpg" }], at: inMs(48 * HOUR), ...change } })).post;
  const plan = async (change) => { const post = await create(change); const reply = await call("POST", `/posts/${post.id}/schedule`, { body: { project } }); assert.equal(reply.post?.status, "scheduled", JSON.stringify(reply)); return reply.post; };
  const stored = () => app.storage()[`posts.${project}`].posts;
  state.requests.length = 0;
  return { app, state, call, create, plan, stored, notices, images, instagram, tiktok, x };
}

test("a photo from the device goes to Zernio in one request and comes back as a file of the post", async () => {
  const { state, call, app, plan } = await bench();
  const { media } = await call("POST", "/media", { body: { file: "file-photo", preview } });
  assert.deepEqual(media, { type: "image", url: "https://media.zernio.com/temp/1_beach.jpg", name: "beach.jpg", size: 2_000_000, thumb: "file-photo" });
  assert.deepEqual(state.requests, ["POST /v2/media/uploads"]);
  assert.equal((await call("POST", "/media", { body: { file: "file-photo" } })).status, 404, "the file is used once");
  const post = await plan({ media: [media] });
  assert.deepEqual(post.media, [media], "its name and preview stay after Zernio answered");
  assert.deepEqual(state.posts[0].mediaItems, [{ type: "image", url: media.url }]);
  assert.deepEqual(await call("POST", "/thumbs", { body: { project, ids: [media.thumb] } }), { thumbs: { "file-photo": preview } });
  assert.ok(!JSON.stringify([media, app.storage()]).includes(KEY));
});

test("a large video is stored first, then confirmed, without the API key in the storage request", async () => {
  const { state, call } = await bench();
  const { media } = await call("POST", "/media", { body: { file: "file-video", preview } });
  assert.deepEqual([media.type, media.url], ["video", "https://media.zernio.com/temp/1_clip.mp4"]);
  assert.deepEqual(state.requests, ["POST /v2/media/uploads", "PUT /up-1", "POST /v2/media/uploads/up-1/complete"]);
  assert.deepEqual([state.uploads[0].bytes, state.uploads[0].completed], [60_000_000, true]);
});

test("a file that cannot be sent says why and nothing is added", async () => {
  const { state, call } = await bench();
  assert.equal((await call("POST", "/media", { body: { file: "file-other" } })).status, 404, "another account's file");
  state.storage = "https://elsewhere.example.com";
  const denied = await call("POST", "/media", { body: { file: "file-video" } });
  assert.deepEqual([denied.status, /Add the file by link/.test(denied.error)], [422, true]);
  state.corrupt = true;
  assert.match((await call("POST", "/media", { body: { file: "file-photo" } })).error, /cannot read this file/);
  state.corrupt = false;
  const noPreview = await call("POST", "/media", { body: { file: "file-photo", preview: "<svg onload=alert(1)>" } });
  assert.equal(noPreview.media.thumb, undefined, "a wrong preview is dropped, not the file");
  assert.equal((await (await bench({ connect: false })).call("POST", "/media", { body: { file: "file-photo" } })).code, "not-connected");
});

test("a scheduled post refused by a network notifies once, with a link to the post", async () => {
  const { app, state, plan, stored, notices } = await bench();
  const post = await plan({ text: "Launch day" });
  await plan({ text: "Later", at: inMs(72 * HOUR) });
  state.requests.length = 0;
  await app.schedule("posts", { as: "test" });
  assert.deepEqual([state.requests, notices], [[], []], "nothing is due: no request");
  stored().find(({ id }) => id === post.id).at = inMs(-HOUR);
  Object.assign(state.posts[0], { status: "failed", scheduledFor: inMs(-HOUR), platforms: [{ ...state.posts[0].platforms[0], status: "failed", error: "The image is too small" }] });
  await app.schedule("posts", { as: "test" });
  await app.schedule("posts", { as: "test" });
  assert.equal(notices.length, 1);
  assert.deepEqual({ ...notices[0] }, { title: "Scheduled post not published", body: "Instagram: The image is too small. “Launch day”", view: "social", item: `${project}/${post.id}`, tag: `failed-${post.id}` });
  assert.equal(stored().find(({ id }) => id === post.id).status, "failed");
  assert.equal((await app.route("GET", `/posts/${post.id}`, { query: { project } })).body.post.status, "failed");
});

test("a published post says nothing, Zernio not answering is no failure, an old failure is not news", async () => {
  const { app, state, plan, stored, notices } = await bench();
  const post = await plan();
  stored()[0].at = inMs(-HOUR);
  state.status = 500;
  await app.schedule("posts", { as: "test" });
  assert.deepEqual([stored()[0].status, notices], ["scheduled", []]);
  state.status = null;
  state.posts[0].status = "published";
  await app.schedule("posts", { as: "test" });
  assert.deepEqual([stored()[0].status, notices], ["published", []]);
  Object.assign(stored().find(({ id }) => id === post.id), { status: "failed", at: inMs(-96 * HOUR) });
  await app.schedule("posts", { as: "test" });
  assert.deepEqual(notices, []);
  const partial = failureNotice({ text: "", results: [{ network: "x", status: "published" }, { network: "instagram", status: "failed", error: "Too small" }] });
  assert.deepEqual(partial, { title: "Post not published on Instagram", body: "Published on X. Instagram: Too small." });
});

test("the preview shows the real posts, and the planned ones above them in the right order", async () => {
  const picture = (name) => `https://scontent-a.cdninstagram.com/v/${name}.jpg?sig=1`;
  const state = { feed: { "acc-instagram": [
    { id: "1", platform: "instagram", message: "Older", createdTime: inMs(-72 * HOUR), picture: picture("older"), permalink: "https://www.instagram.com/p/1/", mediaType: "IMAGE" },
    { id: "2", platform: "instagram", message: "Newest", createdTime: inMs(-2 * HOUR), picture: picture("newest"), permalink: "javascript:alert(1)", mediaType: "VIDEO" },
  ] } };
  const { call, plan, create, state: zernio, instagram, x, images } = await bench({ state });
  await plan({ text: "in two days", at: inMs(48 * HOUR) });
  await plan({ text: "in five days", at: inMs(120 * HOUR), accounts: [instagram, x] });
  await create({ text: "draft in three days", at: inMs(72 * HOUR) });
  await create({ text: "no date", at: null });
  await create({ text: "not here", accounts: [x] });
  zernio.posts.push({ id: "outside", status: "scheduled", content: "from Zernio", scheduledFor: inMs(96 * HOUR), mediaItems: [{ type: "image", url: "https://media.zernio.com/temp/z.jpg" }], platforms: [{ platform: "instagram", accountId: "acc-instagram", status: "pending" }] });
  const first = await call("GET", "/profile", { query: { project, account: instagram } });
  assert.deepEqual([first.current, first.readAt, first.planned.length], [[], null, 3]);
  const read = await call("POST", "/profile/sync", { body: { project, account: instagram } });
  assert.equal(read.error, null);
  assert.deepEqual(read.current.map(({ text, kind, url }) => [text, kind, url]), [["Newest", "video", null], ["Older", "image", "https://www.instagram.com/p/1/"]]);
  assert.deepEqual(read.planned.map(({ text, status, external }) => [text, status, external]), [["in five days", "scheduled", false], ["from Zernio", "scheduled", true], ["draft in three days", "draft", false], ["in two days", "scheduled", false]]);
  assert.equal(read.account.name, "Atlas");
  assert.ok(!JSON.stringify(read).includes("cdninstagram"), "the page gets ids, not addresses");
  assert.deepEqual((await call("GET", "/profile", { query: { project, account: instagram } })).current, read.current, "kept for the next visit");

  const { thumbs } = await call("POST", "/thumbs", { body: { project, ids: [read.current[0].thumb, read.planned[0].thumb, "unknown-id", "../x"] } });
  assert.deepEqual(thumbs, { [read.current[0].thumb]: preview, [read.planned[0].thumb]: preview, "unknown-id": null });
  assert.deepEqual(images.map(([url]) => url).sort(), ["https://media.zernio.com/temp/a.jpg", picture("newest")].sort());
  assert.equal(images[0][1].fit, "inside");
  await call("POST", "/thumbs", { body: { project, ids: [read.current[0].thumb] } });
  assert.equal(images.length, 2, "made once");
  assert.equal(thumbId(picture("newest")), thumbId(picture("newest").replace("sig=1", "sig=2")));
  assert.notEqual(thumbId("https://example.com/i?id=1"), thumbId("https://example.com/i?id=2"));

  const list = await call("GET", "/profiles", { query: { project } });
  assert.deepEqual(list.accounts.find(({ id }) => id === instagram).posts, 2, "the page opens on a profile with posts");

  zernio.noPosts = true;
  const late = await call("POST", "/profile/sync", { body: { project, account: instagram } });
  assert.deepEqual([late.current.length, /does not give access/.test(late.error)], [2, true], "what was read stays");
  assert.equal((await call("GET", "/profile", { query: { project, account: x } })).status, 404);
});

test("moving a post changes its time here and in Zernio, and nothing else", async () => {
  const { call, plan, create, state, tiktok } = await bench();
  const post = await plan({ accounts: [tiktok], media: [{ type: "video", url: "https://media.zernio.com/temp/a.mp4" }], text: "Clip" });
  const at = inMs(100 * HOUR);
  const { post: moved } = await call("POST", `/posts/${post.id}/move`, { body: { project, at } });
  assert.deepEqual([moved.at, moved.text, moved.status], [at, "Clip", "scheduled"]);
  assert.deepEqual([state.posts.length, state.posts[0].scheduledFor, state.posts[0].platforms[0].platformOptions], [1, at, { draft: true }]);
  assert.equal((await call("POST", `/posts/${post.id}/move`, { body: { project, at: inMs(-HOUR) } })).code, "at");
  const draft = await create();
  assert.equal((await call("POST", `/posts/${draft.id}/move`, { body: { project, at } })).post.at, at);
  assert.deepEqual([state.posts.length, state.published], [1, []]);
});

test("unused previews are deleted after a day, the ones of a post are kept", async () => {
  const { app, call, create } = await bench();
  const { media } = await call("POST", "/media", { body: { file: "file-photo", preview } });
  await call("POST", "/media", { body: { file: "file-video", preview } });
  await create({ media: [media] });
  const keys = () => Object.keys(app.storage()).filter((key) => key.startsWith("thumb."));
  await app.schedule("posts", { as: "test" });
  assert.equal(keys().length, 2, "a post may still be being written");
  for (const key of keys()) app.storage()[key].at -= 25 * HOUR;
  app.storage()["thumbs-pruned"].at -= 25 * HOUR;
  await app.schedule("posts", { as: "test" });
  assert.deepEqual(keys(), ["thumb.file-photo"]);
});
