import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { watchPosts } from "../lib/watch.js";
import { answerService, KEYS, PAGE, PERSON } from "./fake-services.js";
import { fakeFetch, KEY } from "./fake-zernio.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const HOUR = 3_600_000;
const MINUTE = 60_000;
const at = (ms) => new Date(Date.now() + ms).toISOString();
const FILES = [{ id: "file-photo", name: "beach.jpg", type: "image/jpeg", size: 2_000_000 }, { id: "file-video", name: "clip.mp4", type: "video/mp4", size: 60_000_000 }, { id: "file-two", name: "two.png", type: "image/png", size: 10 }];

async function bench({ state = {}, connect = true, fetch: broken = null } = {}) {
  state.requests ||= [];
  state.files = FILES;
  const notices = [];
  const zernio = fakeFetch(state);
  const app = testPlugin({ ...plugin, routes: { ...plugin.routes, "POST /watch": async ({ body }, ctx) => { await watchPosts(ctx, body.now); return { ok: true }; } } }, {
    permissions, accountSchedules: ["snapshots", "posts"], files: FILES, web: async () => ({ status: 200, text: "" }),
    noyau: { notify: (notice) => { notices.push(notice); return { sent: true }; }, projects: { links: () => ({ links: [], truncated: false }) } },
    fetch: async (url, init) => {
      assert.ok(!String(url).includes(KEYS.linkedin), "the token never goes in an address");
      const failed = broken?.(new URL(url), init, state);
      if (failed?.hang) await new Promise(() => {});
      if (failed) throw failed;
      const reply = answerService(new URL(url), init.headers, state, init);
      return reply ? new Response(JSON.stringify(reply.body), { status: reply.status, headers: reply.headers }) : zernio(url, init);
    },
  });
  const call = async (method, path, options) => { const { status, body } = await app.route(method, path, options); return status === 200 ? body : { status, ...body }; };
  const linkedin = async () => (await call("GET", "/connections", { query: { project } })).services.find(({ id }) => id === "linkedin");
  const key = (value = KEYS.linkedin) => call("PUT", "/connections/linkedin", { body: { key: value } });
  if (connect) await key();
  const { accounts } = await call("POST", "/accounts", { body: { project, items: [{ network: "linkedin", handle: "in/leo-atlas", ...(connect ? { links: { linkedin: PERSON } } : {}) }, { network: "linkedin", handle: "company/atlas", ...(connect && state.linkedinPages ? { links: { linkedin: PAGE } } : {}) }] } });
  const [person, page] = accounts.map(({ id }) => id);
  const create = async (change) => (await call("POST", "/posts", { body: { project, text: "Hello (all) #launch", accounts: [person], at: at(2 * HOUR), ...change } })).post;
  const schedule = (id) => call("POST", `/posts/${id}/schedule`, { body: { project } });
  const plan = async (change) => { const { id } = await create(change); const reply = await schedule(id); assert.equal(reply.post?.status, "scheduled", JSON.stringify(reply)); return reply.post; };
  const later = (ms) => app.route("POST", "/watch", { body: { now: Date.now() + ms } });
  const get = async (id) => (await call("GET", `/posts/${id}`, { query: { project } })).post;
  return { app, state, call, linkedin, key, person, page, create, schedule, plan, later, get, notices, sent: () => state.linkedinPosts || [] };
}

test("a wrong token is said and not kept; a good one gives the profile, without a figure or the token", async () => {
  const { app, key, linkedin } = await bench({ connect: false });
  const refused = await key("AQwrong-token");
  assert.deepEqual([refused.status, refused.code], [422, "key"]);
  assert.match(refused.error, /^LinkedIn refused the access token/);
  assert.equal((await linkedin()).connected, false);
  await key();
  const service = await linkedin();
  assert.deepEqual([service.connected, service.connection.name, service.can, service.accounts.map(({ id, name, group, followers }) => [id, name, group, followers])], [true, "Léo Atlas", ["publish", "media"], [[PERSON, "Léo Atlas", "Profile", null]]]);
  assert.ok(!JSON.stringify([refused, service, app.storage()]).match(/private words|AQFake/));
});

test("a Page is offered only when the token has that right, and is linked by its address; the profile never is", async () => {
  const { linkedin, call, key } = await bench({ state: { linkedinPages: true }, connect: false });
  await key();
  assert.deepEqual((await linkedin()).accounts.map(({ id, handle, group }) => [id, handle, group]), [[PERSON, "", "Profile"], [PAGE, "company/atlas", "Page"]], "not the Page where the member only reads");
  const { accounts } = await call("GET", "/accounts", { query: { project } });
  assert.deepEqual(accounts.map(({ handle, links }) => [handle, links]), [["in/leo-atlas", {}], ["company/atlas", { linkedin: PAGE }]]);
});

test("planned: nothing leaves before its time, then the post goes out once", async () => {
  const { plan, later, get, sent } = await bench();
  const { id } = await plan();
  await later(HOUR);
  assert.equal(sent().length, 0);
  await later(2 * HOUR + MINUTE);
  await later(2 * HOUR + 2 * MINUTE);
  assert.equal(sent().length, 1);
  assert.deepEqual([sent()[0].author, sent()[0].specificContent["com.linkedin.ugc.ShareContent"]], [PERSON, { shareCommentary: { text: "Hello (all) #launch" }, shareMediaCategory: "NONE" }]);
  const post = await get(id);
  assert.deepEqual([post.status, post.targets[0].url], ["published", "https://www.linkedin.com/feed/update/urn:li:share:701/"]);
});

test("two checks at the same time send one post", async () => {
  const { plan, later, sent } = await bench();
  await plan();
  await Promise.all([later(2 * HOUR + MINUTE), later(2 * HOUR + MINUTE)]);
  assert.equal(sent().length, 1);
});

test("changed, moved, cancelled: only the last word is published", async () => {
  const { call, plan, later, sent, get, person } = await bench();
  const kept = await plan();
  const dropped = await plan({ text: "No" });
  await call("PATCH", `/posts/${kept.id}`, { body: { project, text: "Better", accounts: [person], at: at(2 * HOUR) } });
  await call("POST", `/posts/${kept.id}/move`, { body: { project, at: at(5 * HOUR) } });
  assert.equal((await call("POST", `/posts/${dropped.id}/cancel`, { body: { project } })).post.status, "cancelled");
  await later(3 * HOUR);
  assert.equal(sent().length, 0);
  await later(5 * HOUR + MINUTE);
  assert.deepEqual(sent().map((item) => item.specificContent["com.linkedin.ugc.ShareContent"].shareCommentary.text), ["Better"]);
  const window = { project, from: at(-HOUR), to: at(24 * HOUR) };
  const { posts, error } = await call("POST", "/calendar/sync", { body: window });
  assert.deepEqual([posts.map(({ status }) => status).sort(), error], [["cancelled", "published"], null]);
  assert.equal((await get(kept.id)).status, "published");
});

test("an unclear answer is reported, said once, and never sent again", async () => {
  for (const [name, options] of Object.entries({ "an error of LinkedIn": { state: { linkedinAnswer: [503] } }, "no answer": { fetch: (url, init, state) => (url.pathname === "/v2/ugcPosts" ? ((state.linkedinPosts ||= []).push(init.body), new Error("socket hang up")) : null) } })) {
    const { plan, later, get, sent, notices } = await bench(options);
    const { id } = await plan();
    for (const minutes of [1, 16, 31]) await later(2 * HOUR + minutes * MINUTE);
    assert.equal(sent().length, 1, name);
    const post = await get(id);
    assert.equal(post.status, "failed");
    assert.match(post.targets[0].error, /did not confirm this post\. Look at the account/);
    assert.equal(notices.length, 1);
  }
});

test("a run cut off while sending: the post is reported, not sent again", async () => {
  // The answer never comes, as when Noyau stops in the middle: the post stays "publishing" in the storage.
  const { plan, later, get, sent, call } = await bench({ fetch: (url, init, state) => (url.pathname === "/v2/ugcPosts" ? { hang: (state.linkedinPosts ||= []).push(init.body) } : null) });
  const { id } = await plan();
  later(2 * HOUR + MINUTE);
  while (!sent().length) await new Promise((resolve) => { setTimeout(resolve, 5); });
  assert.equal((await call("POST", `/posts/${id}/cancel`, { body: { project } })).status, 409, "too late to cancel");
  await later(2 * HOUR + 5 * MINUTE);
  assert.notEqual((await get(id)).status, "failed", "it may still be answering");
  await later(2 * HOUR + 40 * MINUTE);
  assert.deepEqual([sent().length, (await get(id)).status], [1, "failed"]);
});

test("LinkedIn away or limiting before anything is sent: tried again, until it is too late", async () => {
  const state = {};
  const { plan, later, get, sent, notices } = await bench({ state });
  const { id } = await plan();
  state.down = "linkedin";
  await later(2 * HOUR + MINUTE);
  assert.deepEqual([(await get(id)).status, notices.length], ["scheduled", 0]);
  state.down = null;
  state.linkedinAnswer = [429];
  await later(2 * HOUR + 16 * MINUTE);
  assert.equal((await get(id)).status, "scheduled");
  state.linkedinAnswer = null;
  await later(2 * HOUR + 31 * MINUTE);
  assert.equal((await get(id)).status, "published");
  const old = await plan();
  const before = sent().length;
  await later(9 * HOUR);
  assert.equal(sent().length, before);
  assert.match((await get(old.id)).targets[0].error, /too long ago/);
});

test("what LinkedIn refuses is said in our words", async () => {
  for (const [answer, expected] of [[[401], /ends after about 60 days/], [[403], /w_member_social/], [[422, "Content is a duplicate of urn:li:share:1"], /already published/], [[422], /Check its text and files/]]) {
    const state = { linkedinAnswer: answer };
    const { plan, later, get, notices } = await bench({ state });
    const { id } = await plan();
    await later(2 * HOUR + MINUTE);
    const post = await get(id);
    assert.equal(post.status, "failed");
    assert.match(post.targets[0].error, expected);
    assert.match(notices[0].body, /^LinkedIn: /);
    assert.ok(!JSON.stringify([post, notices]).includes("private words"));
  }
});

test("the token ended before the time: said at once, nothing sent", async () => {
  const state = {};
  const { plan, later, get, sent, notices } = await bench({ state });
  const { id } = await plan();
  state.linkedinToken = "AQanother";
  await later(2 * HOUR + MINUTE);
  assert.deepEqual([(await get(id)).status, sent().length, notices.length], ["failed", 0, 1]);
});

test("the key is deleted: its posts are not published, not even with a new key", async () => {
  const { call, plan, later, get, sent, key, linkedin, notices } = await bench();
  const { id } = await plan();
  await call("DELETE", "/connections/linkedin", { query: { project } });
  assert.deepEqual((await linkedin()).held, [{ id: "linkedin", name: "Léo Atlas", count: 1, lost: true }]);
  await later(2 * HOUR + MINUTE);
  assert.match((await get(id)).targets[0].error, /not connected any more/);
  await key();
  await later(2 * HOUR + 2 * MINUTE);
  assert.deepEqual([sent().length, notices.length], [0, 1]);
});

test("files: sent once to the account that publishes them, then attached", async () => {
  const { call, plan, later, sent, state, person } = await bench();
  const photo = (await call("POST", "/media", { body: { project, accounts: [person], file: "file-photo" } })).media;
  assert.equal(photo.url, `https://api.linkedin.com/v2/assets/A1#${PERSON}`);
  const video = (await call("POST", "/media", { body: { project, accounts: [person], file: "file-video" } })).media;
  await plan({ media: [photo] });
  await plan({ media: [video] });
  await later(2 * HOUR + MINUTE);
  assert.deepEqual(sent().map((item) => item.specificContent["com.linkedin.ugc.ShareContent"]).map(({ shareMediaCategory, media }) => [shareMediaCategory, media]), ["IMAGE", "VIDEO"].map((category) => [category, [{ status: "READY", media: "urn:li:digitalmediaAsset:A1" }]]));
  assert.deepEqual(state.linkedinFiles, ["A1", "A1"]);
});

test("a Page: its own API, its text protected, one image or several", async () => {
  const { call, plan, later, sent, page, person, create, schedule } = await bench({ state: { linkedinPages: true } });
  const image = (await call("POST", "/media", { body: { project, accounts: [page], file: "file-photo" } })).media;
  assert.equal(image.url, `https://api.linkedin.com/rest/images/urn:li:image:I1#${PAGE}`);
  await plan({ accounts: [page], media: [image] });
  await plan({ accounts: [page], media: [image, image], at: at(3 * HOUR) });
  await plan({ accounts: [person, page], at: at(4 * HOUR) });
  await later(2 * HOUR + MINUTE);
  await later(3 * HOUR + MINUTE);
  await later(4 * HOUR + MINUTE);
  assert.deepEqual(sent().slice(0, 2).map(({ commentary, content }) => [commentary, content]), [["Hello \\(all\\) #launch", { media: { id: "urn:li:image:I1" } }], ["Hello \\(all\\) #launch", { multiImage: { images: [{ id: "urn:li:image:I1" }, { id: "urn:li:image:I1" }] } }]]);
  assert.deepEqual(sent().slice(2).map(({ author }) => author), [PERSON, PAGE]);
  assert.match((await call("POST", "/media", { body: { project, accounts: [page], file: "file-video" } })).error, /cannot be sent to a company Page/);
  assert.match((await schedule((await create({ accounts: [person, page], media: [image] })).id)).issues[0].message, /one post for each account/);
});

test("reasons given before planning", async () => {
  const { create, schedule } = await bench();
  const link = (type, url = "https://example.com/a.jpg") => ({ type, url });
  const mine = (type) => link(type, `https://api.linkedin.com/v2/assets/A1#${PERSON}`);
  for (const [change, expected] of [[{ text: "a".repeat(3001) }, /longer than 3,000/], [{ media: [link("image")] }, /needs the file itself/], [{ media: [mine("document")] }, /Documents cannot/], [{ media: [mine("video"), mine("image")] }, /one video, or images/], [{ media: Array.from({ length: 10 }, () => mine("image")) }, /9 images at most/], [{ media: [link("image", "https://api.linkedin.com/v2/assets/A1#urn:li:person:other")] }, /another LinkedIn account/]]) {
    const reply = await schedule((await create(change)).id);
    assert.match(reply.issues?.[0].message || JSON.stringify(reply), expected);
  }
});

test("next to Zernio: files and posts of the other networks still go there", async () => {
  const { call, state } = await bench();
  await call("PUT", "/connections/zernio", { body: { key: KEY } });
  const { media } = await call("POST", "/media", { body: { file: "file-two" } });
  assert.match(media.url, /^https:\/\/media\.zernio\.com\//);
  assert.equal(state.linkedinFiles, undefined);
});
