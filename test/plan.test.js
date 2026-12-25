// Plans without accounts: network tags, and the project's shared files kept as references until the post leaves.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { fakeFetch, KEY } from "./fake-zernio.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const other = "project-def-1b2c3d";
const HOUR = 3_600_000;
const inMs = (ms) => new Date(Date.now() + ms).toISOString();
const period = { from: inMs(-24 * HOUR), to: inMs(20 * 24 * HOUR) };
const preview = `data:image/webp;base64,${Buffer.from("preview").toString("base64")}`;
const coded = (message, code) => Object.assign(new Error(message), { code });

// The published bench does not know the project's files yet: they are added around it, as Noyau gives them.
async function bench({ connect = false } = {}) {
  const state = { requests: [], posts: [], published: [] };
  const shared = new Map([
    ["Posts reel.mp4", { type: "video/mp4", size: 60_000_000 }], ["cover.png", { type: "image/png", size: 900_000 }], ["dance.gif", { type: "image/gif", size: 90_000 }], ["raw.mp4", { type: "video/mp4", size: 300_000_000, tooLarge: true }],
  ]);
  const asked = [];
  const files = [...shared].map(([name, { type, size }], index) => ({ id: `copy-${index}`, name, type, size }));
  state.files = files;
  const extra = (ctx) => ({
    ...ctx,
    files: { ...ctx.files, fromProject: async ({ projectId, name }) => {
      asked.push(["copy", projectId, name]);
      const file = projectId === project && shared.has(name) && files.find((item) => item.name === name);
      if (!file) throw coded("This file is no longer in the project's files.", "not-found");
      if (shared.get(name).tooLarge) throw coded("This video is too large (at most 100 MB).", "too-large");
      return { ...file };
    } },
    noyau: { ...ctx.noyau, projects: { ...ctx.noyau.projects,
      files: async ({ projectId, search = "", offset = 0, limit }) => {
        asked.push(["list", projectId, search]);
        const found = projectId === project ? [...shared].filter(([name]) => name.includes(search)) : [];
        const page = Math.min(limit, 2);
        return { files: found.slice(offset, offset + page).map(([name, file]) => ({ name, updatedAt: 1, folder: null, tooLarge: false, ...file })), next: offset + page < found.length ? offset + page : null };
      },
      fileThumbnail: async ({ name }) => ({ name, data: preview }),
    } },
  });
  const routes = Object.fromEntries(Object.entries(plugin.routes).map(([path, handler]) => [path, (request, ctx) => handler(request, extra(ctx))]));
  const app = testPlugin({ ...plugin, routes }, { permissions, accountSchedules: ["snapshots", "posts"], files, fetch: fakeFetch(state), web: async () => ({ status: 200, text: "" }), noyau: { projects: { list: () => ({ projects: [{ id: project, name: "Atlas" }, { id: other, name: "Orbit" }] }), data: () => ({ data: null, updatedAt: null }), links: () => ({ links: [], truncated: false }) } } });
  const call = async (method, path, options) => { const { status, body } = await app.route(method, path, options); return status === 200 ? body : { status, ...body }; };
  if (connect) await call("PUT", "/connections/zernio", { body: { key: KEY } });
  const create = (change) => call("POST", "/posts", { body: { project, text: "Hello", at: inMs(48 * HOUR), ...change } });
  const schedule = (id) => call("POST", `/posts/${id}/schedule`, { body: { project } });
  const addAccount = async (network, handle, link) => (await call("POST", "/accounts", { body: { project, items: [{ network, handle, links: link ? { zernio: link } : {} }] } })).accounts.find((account) => account.handle === handle).id;
  const board = () => call("GET", "/calendar", { query: { project, ...period } });
  state.requests.length = 0;
  return { app, state, shared, asked, call, create, schedule, addAccount, board };
}
const places = ({ targets }) => targets.map(({ id, network, handle }) => [Boolean(id), network, handle]);

test("a project without any account: drafts tagged with networks, in the calendar, nothing asked of a service", async () => {
  const { state, call, create, board } = await bench();
  assert.deepEqual([(await board()).accounts, (await board()).posts], [[], []]);
  const { post } = await create({ networks: ["tiktok", "instagram", "tiktok", "myspace"], accounts: ["unknown"] });
  assert.equal(post.status, "draft");
  assert.deepEqual(places(post), [[false, "instagram", null], [false, "tiktok", null]]);
  assert.deepEqual(post.targets.map(({ label }) => label), ["Instagram", "TikTok"]);
  assert.deepEqual((await board()).posts.map(({ id }) => id), [post.id]);
  const edited = await call("PATCH", `/posts/${post.id}`, { body: { project, text: "Later", networks: ["x"], at: null } });
  assert.deepEqual([places(edited.post), edited.post.at], [[[false, "x", null]], null]);
  assert.equal((await board()).undated.length, 1);
  assert.equal((await create({ text: "", networks: "instagram" })).status, 400);
  assert.deepEqual(state.requests, []);
});

test("a tagged network is never published: no account, or an account not chosen, says so plainly", async () => {
  const { state, call, create, schedule, addAccount } = await bench({ connect: true });
  const one = (await create({ networks: ["instagram"] })).post;
  const refused = await schedule(one.id);
  assert.deepEqual([refused.status, refused.error], [400, "Instagram has no account yet. Publishing needs one: add it in Accounts. Until then this post stays a draft."]);
  const x = await addAccount("x", "atlas_hq", "acc-x");
  state.requests.length = 0;
  const mixed = (await create({ accounts: [x], networks: ["x", "instagram", "tiktok"] })).post;
  assert.deepEqual(places(mixed), [[true, "x", "atlas_hq"], [false, "instagram", null], [false, "tiktok", null]], "the account takes the place of its network's tag");
  assert.match((await schedule(mixed.id)).error, /^Instagram and TikTok have no account yet\./);
  const later = (await create({ networks: ["x"] })).post;
  assert.equal((await schedule(later.id)).error, "Choose at least one account for X.");
  // A planned post cannot take a tag either.
  const planned = (await create({ accounts: [x] })).post;
  assert.equal((await schedule(planned.id)).post.status, "scheduled");
  assert.equal((await call("PATCH", `/posts/${planned.id}`, { body: { project, text: "Hello", accounts: [x], networks: ["tiktok"], at: planned.at } })).status, 400);
  assert.equal(state.posts.length, 1);
  assert.deepEqual(state.posts[0].platforms.map(({ platform }) => platform), ["twitter"]);
  // The account exists now: the draft is attached to it, and leaves.
  await call("PATCH", `/posts/${later.id}`, { body: { project, text: "Attached", accounts: [x], networks: ["x"], at: later.at } });
  assert.equal((await schedule(later.id)).post.status, "scheduled");
  assert.deepEqual(state.published, []);
});

test("the project's files: listed, searched and shown for this project only", async () => {
  const { asked, call } = await bench();
  const list = await call("POST", "/project-files", { body: { project } });
  assert.deepEqual([list.files.map(({ name }) => name), list.next], [["Posts reel.mp4", "cover.png"], 2]);
  assert.deepEqual((await call("POST", "/project-files", { body: { project, search: "cover" } })).files.map(({ name }) => name), ["cover.png"]);
  assert.deepEqual(await call("POST", "/project-files/thumb", { body: { project, name: "cover.png" } }), { data: preview });
  const before = asked.length;
  for (const path of ["/project-files", "/project-files/thumb", "/project-files/choose"]) assert.equal((await call("POST", path, { body: { project: "../x", name: "cover.png" } })).status, 400);
  assert.equal(asked.length, before);
});

test("a chosen file is only named by the draft, without a service, and keeps its image", async () => {
  const { app, state, call, create } = await bench();
  const { media } = await call("POST", "/project-files/choose", { body: { project, name: "Posts reel.mp4", preview } });
  assert.match(media.thumb, /^p[0-9a-f]{32}$/);
  assert.deepEqual({ ...media, thumb: null }, { type: "video", file: "Posts reel.mp4", name: "Posts reel.mp4", size: 60_000_000, thumb: null });
  assert.equal((await call("POST", "/project-files/choose", { body: { project, name: "dance.gif" } })).media.type, "gif", "found on a later page");
  const { post } = await create({ networks: ["instagram"], media: [media] });
  assert.deepEqual(post.media, [media]);
  assert.deepEqual((await call("POST", "/thumbs", { body: { project, ids: [media.thumb] } })).thumbs, { [media.thumb]: preview });
  assert.deepEqual(state.requests, []);
  assert.equal((await call("POST", "/project-files/choose", { body: { project, name: "gone.png" } })).status, 404);
  assert.match((await call("POST", "/project-files/choose", { body: { project, name: "raw.mp4" } })).error, /too large/);
  assert.match((await call("POST", "/media", { body: { project, projectFile: "cover.png" } })).error, /Connect a service that stores files/);
  for (const wrong of [{ type: "image", file: 5 }, { type: "document", file: "a.pdf" }, { type: "image", file: "a".repeat(301) }]) assert.equal((await create({ media: [wrong] })).status, 400);
  assert.ok(app.storage()[`posts.${project}`].posts.length >= 1);
});

test("scheduling sends the named files first, and a file that left the project is said", async () => {
  const { state, shared, asked, call, create, schedule, addAccount } = await bench({ connect: true });
  const instagram = await addAccount("instagram", "atlas.app", "acc-instagram");
  state.requests.length = 0;
  const { media } = await call("POST", "/project-files/choose", { body: { project, name: "cover.png", preview } });
  const { post } = await create({ accounts: [instagram], media: [media] });
  const waiting = await schedule(post.id);
  assert.equal(waiting.unsent, true);
  assert.match(waiting.issues[0].message, /^cover\.png was not sent to Zernio yet/);
  assert.deepEqual([state.posts, state.requests, asked.filter(([what]) => what === "copy")], [[], [], []]);
  const { media: sent } = await call("POST", "/media", { body: { project, accounts: [instagram], projectFile: "cover.png" } });
  assert.match(sent.url, /^https:\/\/media\.zernio\.com\//);
  await call("PATCH", `/posts/${post.id}`, { body: { project, text: "Hello", accounts: [instagram], at: post.at, media: [{ ...sent, thumb: media.thumb }] } });
  const planned = await schedule(post.id);
  assert.equal(planned.post.status, "scheduled");
  assert.equal(planned.post.media[0].thumb, media.thumb);
  assert.deepEqual(state.posts[0].mediaItems, [{ type: "image", url: sent.url }]);
  shared.delete("cover.png");
  const gone = await call("POST", "/media", { body: { project, projectFile: "cover.png" } });
  assert.deepEqual([gone.status, gone.error], [404, "This file is no longer in the project's files. Remove it or choose another one."]);
  assert.match((await call("POST", "/media", { body: { project, projectFile: "raw.mp4" } })).error, /too large/);
});

test("the voice assistant also reads the plan of a project without accounts", async () => {
  const { call, create } = await bench();
  await create({ text: "Teaser", networks: ["tiktok"] });
  const { posts } = await call("GET", "/voice/planned", { query: { from: period.from.slice(0, 10), to: period.to.slice(0, 10) } });
  assert.deepEqual(posts.map(({ project: name, text, accounts }) => [name, text, accounts]), [["Atlas", "Teaser", ["TikTok"]]]);
});
