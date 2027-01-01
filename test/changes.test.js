// An agent asks to add or remove accounts: Noyau shows the plan on a card, then sends back what the person read. Exactly the fields of Noyau's docs/plugins.md.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { applyChange, planChange } from "../lib/changes.js";
import { answerService, KEYS } from "./fake-services.js";
import { fakeFetch, KEY } from "./fake-zernio.js";

const { permissions, contributes } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const DAY = 86_400_000;
const today = new Date().toISOString().slice(0, 10);
const INSTAGRAM = { network: "instagram", handle: "atlas.app" };
const X = { network: "x", handle: "atlas_hq" };
const REDDIT = { network: "reddit", handle: "u/atlas" };
const LINKS = [{ url: "https://www.tiktok.com/@atlas.video", count: 1, file: "README.md" }];
const FILE = { version: 1, accounts: [{ network: "telegram", handle: "atlas_news", days: { [today]: { followers: 5 } } }] };

// `state.isDown`: no service answers.
async function bench({ networks = [], links = LINKS, truncated = false, follow = [X, REDDIT] } = {}) {
  const state = { requests: [], posts: [], published: [] };
  const app = testPlugin(plugin, {
    permissions, accountSchedules: ["snapshots"], web: async () => { throw new Error("robots"); },
    fetch: async (url, init = {}) => {
      if (state.isDown) return new Response("{}", { status: 503 });
      const reply = answerService(new URL(url), init.headers || {}, state, init);
      return reply ? new Response(JSON.stringify(reply.body), { status: reply.status }) : fakeFetch(state)(url, init);
    },
    noyau: { projects: { links: () => ({ links, truncated }), data: async () => ({ data: FILE, updatedAt: new Date().toISOString() }) }, comments: { view: async () => ({ networks }) } },
  });
  const route = (method, path, options) => app.route(method, path, options);
  const connect = (id, key) => route("PUT", `/connections/${id}`, { body: { key } });
  if (follow.length) await route("POST", "/accounts", { body: { project, items: follow } });
  const rows = async () => (await route("GET", "/accounts", { query: { project } })).body.accounts;
  const plan = (change) => route("POST", "/changes/accounts/plan", { body: { project, add: [], remove: [], ...change } });
  const apply = (change, shown) => route("POST", "/changes/accounts", { body: { project, add: [], remove: [], ...change, shown } });
  const saved = () => JSON.stringify(Object.entries(app.storage()).filter(([key]) => /^(project|history|grid|totals|posts)\./.test(key)));
  const type = async (date = today) => { const { id } = (await rows()).find(({ network }) => network === "reddit"); assert.equal((await route("PUT", `/accounts/${id}/figures`, { body: { project, date, followers: 12 } })).status, 200); };
  const schedule = async () => {
    const { id } = (await rows()).find(({ network }) => network === "x");
    const { post } = (await route("POST", "/posts", { body: { project, text: "Hello", accounts: [id], media: [], at: new Date(Date.now() + 2 * DAY).toISOString(), timezone: "Europe/Paris" } })).body;
    assert.equal((await route("POST", `/posts/${post.id}/schedule`, { body: { project } })).status, 200);
    return post.id;
  };
  const names = async () => (await rows()).map(({ handle }) => handle);
  return { app, state, route, connect, plan, apply, saved, type, schedule, names };
}

test("the manifest names the two routes, and the plugin has them", () => {
  assert.deepEqual(contributes.changes, [{ id: "accounts", title: "Accounts", plan: "POST /changes/accounts/plan", apply: "POST /changes/accounts" }]);
  for (const route of [contributes.changes[0].plan, contributes.changes[0].apply]) assert.equal(typeof plugin.routes[route], "function");
});

test("plan: what is linked, billed, published and lost is said, in the order asked, and nothing is written", async () => {
  const { connect, plan, type, schedule, saved } = await bench({ networks: [{ id: "x", handle: "atlas_hq", isOn: true }] });
  await connect("zernio", KEY);
  await type();
  await schedule();
  const before = saved();
  const { status, body } = await plan({ add: [{ network: "tiktok", handle: "https://www.tiktok.com/@atlas.video" }, { network: "instagram", handle: "@atlas.app" }], remove: [REDDIT, X] });
  assert.equal(status, 200);
  assert.deepEqual(body.add, [
    { network: "tiktok", handle: "atlas.video", origin: "folder", paidBy: null, publishesBy: null },
    { ...INSTAGRAM, origin: "service", paidBy: null, publishesBy: "zernio" },
  ]);
  const [reddit, x] = body.remove;
  assert.deepEqual(reddit, { ...REDDIT, figuresSince: today, typedDays: 1, plannedPosts: 0, comments: false });
  assert.match(x.figuresSince, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(x, { ...X, figuresSince: x.figuresSince, typedDays: 0, plannedPosts: 1, comments: true });
  assert.equal(saved(), before);
});

test("plan: where an account comes from, and a paid key that will read it", async () => {
  const { connect, plan } = await bench({ follow: [REDDIT], networks: [{ id: "youtube", handle: "atlas.tv" }], links: [...LINKS, { url: "https://www.threads.net/@atlas.made", count: 1, file: null, source: "playbook" }] });
  await connect("twitterapis", KEYS.twitterapis);
  const { body } = await plan({ add: [X, { network: "youtube", handle: "atlas.tv" }, { network: "threads", handle: "atlas.made" }, { network: "telegram", handle: "atlas_news" }] });
  assert.deepEqual(body.add.map(({ origin, paidBy, publishesBy }) => [origin, paidBy, publishesBy]), [["none", "twitterapis", null], ["comments", null, null], ["playbook", null, null], ["agents", null, null]]);
});

test("plan: a service that does not answer, or a search cut short, is unknown, never said to be nothing", async () => {
  const { connect, plan, state } = await bench();
  await connect("zernio", KEY);
  state.isDown = true;
  assert.deepEqual((await plan({ add: [INSTAGRAM] })).body.add, [{ ...INSTAGRAM, origin: "unknown", paidBy: null, publishesBy: "unknown" }]);
  assert.equal((await (await bench({ truncated: true })).plan({ add: [INSTAGRAM] })).body.add[0].origin, "unknown");
});

test("refused as a whole, with the code Noyau knows", async () => {
  const { plan, apply, saved } = await bench();
  const before = saved();
  const many = Array.from({ length: 49 }, (_, index) => ({ network: "x", handle: `atlas_${index}` }));
  for (const [code, change] of [
    ["handle", { add: [INSTAGRAM, { network: "x", handle: "not-a-handle!" }] }], ["present", { add: [INSTAGRAM, { network: "x", handle: "@Atlas_HQ" }] }],
    ["present", { add: [INSTAGRAM, { network: "instagram", handle: "https://www.instagram.com/atlas.app" }] }], ["absent", { remove: [X, INSTAGRAM] }], ["absent", { remove: [X, { network: "x", handle: "@Atlas_HQ" }] }], ["full", { add: many }],
  ]) for (const reply of [await plan(change), await apply(change, { add: [], remove: [] })]) assert.deepEqual([reply.status >= 400 && reply.status < 500, reply.body.code], [true, code]);
  assert.equal((await plan({ add: many, remove: [X] })).status, 200, "the place of the one that leaves counts");
  assert.equal(saved(), before);
  const linkedin = await bench({ follow: [{ network: "linkedin", handle: "company/atlas" }] });
  assert.equal((await linkedin.plan({ remove: [{ network: "linkedin", handle: "in/atlas" }] })).body.code, "absent", "a person's page is not the company's");
});

test("apply: more to lose than the person read answers 409 with the new effect, and nothing is written", async () => {
  const { connect, plan, apply, type, schedule, saved } = await bench();
  await connect("zernio", KEY);
  const change = { add: [INSTAGRAM], remove: [X, REDDIT] };
  const { body: shown } = await plan(change);
  for (const grow of [schedule, type]) {
    const { body: read } = await plan(change);
    await grow();
    const before = saved();
    const reply = await apply(change, read);
    assert.deepEqual([reply.status, reply.body.code, reply.body.effect], [409, "outdated", (await plan(change)).body]);
    assert.equal(saved(), before);
  }
  const { body: now } = await plan(change);
  for (const wrong of [undefined, null, {}, shown, { ...now, add: [] }, { ...now, add: [{ ...now.add[0], publishesBy: null }] }, { ...now, add: [{ ...now.add[0], origin: "folder" }] }, { ...now, remove: [...now.remove].reverse() }]) assert.equal((await apply(change, wrong)).status, 409, JSON.stringify(wrong));
});

test("apply: the same or less is done; the figures of the account that leaves go, and its posts stay planned", async () => {
  const { app, state, connect, plan, apply, type, schedule, names, route } = await bench();
  await connect("zernio", KEY);
  await type();
  await type(new Date(Date.now() - DAY).toISOString().slice(0, 10));
  const [first] = [await schedule(), await schedule()];
  const change = { add: [INSTAGRAM], remove: [X, REDDIT] };
  const { body: shown } = await plan(change);
  await route("POST", `/posts/${first}/cancel`, { body: { project } });
  const { body: { accounts } } = await route("GET", "/accounts", { query: { project } });
  const reddit = accounts.find(({ network }) => network === "reddit");
  await route("PUT", `/accounts/${reddit.id}/figures`, { body: { project, date: new Date(Date.now() - DAY).toISOString().slice(0, 10) } });
  const reply = await apply(change, shown);
  assert.equal(reply.status, 200);
  assert.deepEqual([await names(), state.posts.length, state.published], [["atlas.app"], 1, []]);
  const kept = app.storage();
  for (const { id } of accounts) assert.deepEqual(Object.keys(kept).filter((key) => key.endsWith(id)), []);
  assert.equal((await route("GET", "/accounts", { query: { project } })).body.accounts[0].links.zernio, "acc-instagram", "linked by the next update, as the card said");
  assert.equal((await apply(change, shown)).body.code, "absent", "a second tap does nothing");
});

test("apply: adding and removing are one writing of the list", async () => {
  const writes = [];
  const saved = new Map([[`project.${project}`, { accounts: [{ id: "a1", ...X, links: {}, unlinked: [], checked: {}, prefer: {} }] }]]);
  const storage = { get: async (key) => structuredClone(saved.get(key)), set: async (key, value) => { writes.push(key); saved.set(key, structuredClone(value)); }, delete: async (key) => { saved.delete(key); }, list: async () => [...saved.keys()] };
  const ctx = { storage, profile: { id: "alex" }, accountSecrets: { get: async () => null }, noyau: { projects: { links: async () => ({ links: [], truncated: false }), data: async () => null } } };
  const change = { project, add: [INSTAGRAM], remove: [X] };
  const shown = await planChange(ctx, change);
  assert.deepEqual(writes, []);
  assert.deepEqual(await applyChange(ctx, { ...change, shown }), { ok: true });
  assert.deepEqual([writes, saved.get(`project.${project}`).accounts.map(({ handle }) => handle)], [[`project.${project}`], ["atlas.app"]]);
});
