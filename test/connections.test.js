// Several connections for one service: each project reads and publishes through the one it uses, and through no other.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { clientOf, renewKeys, use } from "../lib/connections.js";
import { PROVIDERS } from "../lib/providers/index.js";
import { runSnapshots } from "../lib/sync.js";
import { ACCOUNTS, fakeFetch, KEY } from "./fake-zernio.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const [atlas, beacon, orion] = ["project-abc-0a1b2c", "project-def-3d4e5f", "project-ghi-6a7b8c"];
const OTHER_KEY = "other-key-not-a-secret";
const HOUR = 3_600_000;
const inHours = (hours) => new Date(Date.now() + hours * HOUR).toISOString();
const period = { from: inHours(-24), to: inHours(240) };
const account = (id, username, followersCount) => ({ ...ACCOUNTS[0], id, username, displayName: username, followersCount });

function bench({ storage = {}, secrets = {} } = {}) {
  const state = { requests: [], others: { [OTHER_KEY]: { requests: [], accounts: [account("beacon-instagram", "beacon.app", 70)] } } };
  const app = testPlugin(plugin, { permissions, accountSchedules: ["snapshots", "posts", "insights"], storage, accountSecrets: secrets, fetch: fakeFetch(state), web: async () => ({ status: 200, text: "" }), noyau: { projects: { links: () => ({ links: [], truncated: false }) } } });
  const call = async (method, path, options) => { const { status, body } = await app.route(method, path, options); return status === 200 ? body : { status, ...body }; };
  const zernio = async (project) => (await call("GET", "/connections", { query: { project } })).services.find(({ id }) => id === "zernio");
  const connect = async (body, id = "zernio") => { const reply = await call("PUT", `/connections/${id}`, { body }); return reply.services ? reply.services.find((service) => service.id === "zernio") : reply; };
  const choose = (project, connection) => call("PUT", "/connections/zernio/use", { body: { project, connection } });
  const add = async (project, handle) => (await call("POST", "/accounts", { body: { project, items: [{ network: "instagram", handle }] } })).accounts;
  const rows = async (project) => (await call("GET", "/accounts", { query: { project } })).accounts;
  const plan = async (project) => {
    const [{ id }] = await rows(project);
    const { post } = await call("POST", "/posts", { body: { project, text: "Hello", accounts: [id], media: [{ type: "image", url: "https://example.com/a.png" }], at: inHours(48) } });
    return call("POST", `/posts/${post.id}/schedule`, { body: { project } });
  };
  const sync = (project) => call("POST", "/calendar/sync", { body: { project, ...period } });
  return { app, state, other: state.others[OTHER_KEY], call, zernio, connect, choose, add, rows, plan, sync };
}

// Atlas uses the first connection, Beacon has its own.
async function two() {
  const all = bench();
  await all.add(atlas, "atlas.app");
  await all.connect({ key: KEY });
  await all.add(beacon, "beacon.app");
  const { connection } = await all.connect({ key: OTHER_KEY, project: beacon });
  return { ...all, own: connection.id };
}

test("a separate key serves its project alone, and each project only sees its own accounts", async () => {
  const { app, own, zernio, rows } = await two();
  assert.match(own, /^zernio\.[0-9a-f]{6}$/);
  const [first, second, none] = [await zernio(atlas), await zernio(beacon), await zernio(orion)];
  assert.deepEqual([first.connection, first.accounts.map(({ handle }) => handle)], [{ id: "zernio", name: "@atlas.app", projects: [] }, ["atlas.app", "atlas_hq"]]);
  assert.deepEqual([second.connection, second.accounts.map(({ handle }) => handle)], [{ id: own, name: "@beacon.app", projects: [] }, ["beacon.app"]]);
  assert.deepEqual(first.choices, [{ id: own, name: "@beacon.app", projects: [beacon] }]);
  assert.deepEqual(second.choices, [{ id: "zernio", name: "@atlas.app", projects: [atlas] }]);
  assert.equal(none.connection.id, "zernio", "a project that never chose uses the first connection");
  assert.deepEqual([(await rows(atlas))[0].links, (await rows(beacon))[0].links], [{ zernio: "acc-instagram" }, { [own]: "beacon-instagram" }]);
  assert.ok(![KEY, OTHER_KEY].some((key) => JSON.stringify([first, second, app.storage()]).includes(key)));
});

test("figures: each project is read through its own connection, and a refused key is told to its project only", async () => {
  const { app, other, own, call, rows } = await two();
  await app.schedule("snapshots", { as: "test" });
  const board = async (project) => call("GET", "/dashboard", { query: { project } });
  assert.deepEqual([(await board(atlas)).total.followers, (await board(beacon)).total.followers], [1300, 70]);
  assert.equal((await rows(beacon))[0].status.source, own);
  other.status = 401;
  await call("POST", "/refresh");
  assert.match((await board(beacon)).sync.error, /refused the API key/);
  assert.equal((await board(atlas)).sync.error, null);
  other.status = null;
  // Same handle in a project that uses no connection: nobody is asked for it.
  await call("PUT", "/connections/zernio/use", { body: { project: orion, connection: null } });
  await call("POST", "/accounts", { body: { project: orion, items: [{ network: "instagram", handle: "beacon.app" }] } });
  await app.schedule("snapshots", { as: "test" });
  assert.deepEqual((await rows(orion)).map(({ links, status }) => [links, status.code]), [[{}, "needs-service"]]);
  await call("PUT", `/connections/${own}`, { body: { key: OTHER_KEY, project: beacon } });
  assert.deepEqual((await rows(orion))[0].links, {}, "connecting it for Beacon links nothing in Orion");
});

test("posts: a project never publishes, nor links an account, through a connection it did not choose", async () => {
  const { state, other, own, call, choose, plan, rows } = await two();
  assert.equal((await plan(beacon)).post.status, "scheduled");
  assert.deepEqual([state.posts || [], other.posts.length], [[], 1]);
  const [{ id }] = await rows(beacon);
  const refused = await call("PATCH", `/accounts/${id}`, { body: { project: beacon, network: "instagram", handle: "beacon.app", links: { zernio: "acc-instagram" } } });
  assert.deepEqual([refused.status, refused.error], [400, "This project does not use this Zernio connection."]);
  assert.equal((await call("POST", "/accounts", { body: { project: atlas, items: [{ network: "x", handle: "atlas_hq", links: { [own]: "acc-x" } }] } })).status, 400);
  // The link to its former connection is still there: it must not be used.
  await choose(beacon, null);
  assert.equal((await plan(beacon)).code, "not-connected");
  await choose(beacon, "zernio");
  assert.match((await plan(beacon)).error, /Link @beacon\.app \(Instagram\) to its account in Zernio first/);
  assert.deepEqual([state.posts || [], other.posts.length], [[], 1]);
});

test("a scheduled post stays with the connection that holds it: read, moved and cancelled there after a change", async () => {
  const { state, other, own, call, zernio, choose, plan, sync } = await two();
  const { post } = await plan(beacon);
  other.posts.push({ ...structuredClone(other.posts[0]), id: "elsewhere", externalId: null });
  assert.equal((await sync(beacon)).posts.length, 2, "a post made in the service itself is shown");
  await choose(beacon, "zernio");
  assert.deepEqual((await zernio(beacon)).held, [{ id: own, name: "@beacon.app", count: 1 }]);
  other.requests.length = 0;
  other.posts[0].scheduledFor = inHours(50);
  const { posts, error } = await sync(beacon);
  assert.deepEqual([posts.length, posts[0].id, posts[0].at, error], [1, post.id, other.posts[0].scheduledFor, null]);
  assert.ok(other.requests.length && other.requests.every((line) => /^GET \/v2\/posts\/post-/.test(line)), "asked for this post by its id, and for nothing else");
  await call("POST", `/posts/${post.id}/move`, { body: { project: beacon, at: inHours(60) } });
  assert.equal(other.posts.find(({ id }) => id.startsWith("post-")).scheduledFor, (await sync(beacon)).posts[0].at);
  assert.equal((await call("POST", `/posts/${post.id}/cancel`, { body: { project: beacon } })).post.status, "cancelled");
  assert.deepEqual([other.posts.map(({ id }) => id), state.posts || [], (await zernio(beacon)).held], [["elsewhere"], [], []]);
});

test("using the connection of another project takes one request and links the accounts by their handle", async () => {
  const { own, zernio, choose, add, rows } = await two();
  await add(orion, "beacon.app");
  const reply = await choose(orion, own);
  assert.deepEqual(reply.services[0].connection, { id: own, name: "@beacon.app", projects: [beacon] });
  assert.deepEqual((await rows(orion))[0].links, { [own]: "beacon-instagram" });
  assert.deepEqual((await zernio(beacon)).connection.projects, [orion]);
  for (const [wrong, project] of [["zernio.ffffff", orion], ["buffer", orion], [own, "nowhere"]]) assert.ok([400, 404].includes((await choose(project, wrong)).status));
  assert.equal((await zernio(orion)).connection.id, own);
});

test("disconnecting: the projects that chose the key are left without one, the others keep theirs", async () => {
  const { app, own, call, zernio, choose, connect, plan } = await two();
  await plan(beacon);
  await choose(orion, own);
  assert.equal((await call("DELETE", `/connections/${own}`, { query: { project: orion } })).services[0].connected, false);
  assert.deepEqual([(await zernio(beacon)).connected, (await zernio(orion)).connected, (await zernio(atlas)).connection.id], [false, false, "zernio"]);
  assert.deepEqual((await zernio(beacon)).choices.map(({ id }) => id), ["zernio"], "a connection without its key is not offered");
  await app.schedule("snapshots", { as: "test" });
  assert.equal((await connect({ key: OTHER_KEY, project: beacon })).connection.id, own, "it comes back with the posts it holds");
  assert.deepEqual((await zernio(beacon)).held.map(({ count }) => count), [1]);
  await call("DELETE", "/connections/zernio");
  assert.equal((await zernio(atlas)).connected, false, "never the key of another project instead");
});

test("agents: without a project the key is the first one; with a project, its own, replaced when it has one", async () => {
  const { connect, zernio, own } = await two();
  assert.equal((await connect({ key: OTHER_KEY })).connection.id, "zernio");
  assert.deepEqual((await zernio(atlas)).accounts.map(({ handle }) => handle), ["beacon.app"]);
  assert.equal((await connect({ key: KEY, project: beacon })).connection.id, own);
  assert.deepEqual((await zernio(beacon)).accounts.map(({ handle }) => handle), ["atlas.app", "atlas_hq"]);
  assert.notEqual((await connect({ key: OTHER_KEY, project: beacon, separate: true })).connection.id, own);
  assert.equal((await connect({ key: "wrong-key-value", project: orion })).status, 422);
  assert.deepEqual([(await zernio(orion)).connection.id, (await zernio(orion)).choices.length], ["zernio", 2], "a refused key changes nothing");
  assert.equal((await connect({ key: KEY, project: "nowhere" })).status, 400);
});

test("names: the first account, then a number, then the one the user types", async () => {
  const { call, connect, own, zernio } = await two();
  assert.equal((await connect({ key: KEY, project: orion })).connection.name, "@atlas.app 2");
  assert.equal((await call("PATCH", `/connections/${own}`, { body: { name: "  Beacon   team ", project: beacon } })).services[0].connection.name, "Beacon team");
  await connect({ key: OTHER_KEY, project: beacon });
  assert.equal((await zernio(beacon)).connection.name, "Beacon team", "a new key keeps the typed name");
  assert.equal((await call("PATCH", "/connections/zernio", { body: { name: "Beacon team" } })).status, 409);
  assert.equal((await call("PATCH", "/connections/zernio", { body: { name: " " } })).code, "name");
});

test("a service holds its counts and lists for each connection, and the number of keys has a limit", async () => {
  const { connect } = await two();
  const provider = { id: "keeper", can: ["stats"], networks: [], connect: (ctx, key) => ({ keep: () => ctx.storage.set("keeper.usage", key), read: () => ctx.storage.get("keeper.usage"), refreshed: () => ctx.storage.get("refreshed") }) };
  PROVIDERS.push(provider);
  try {
    const stored = new Map([["refreshed", 7]]);
    const secrets = { "keeper-key": "one", "keeper.aaaaaa-key": "two" };
    const ctx = { storage: { get: async (key) => stored.get(key), set: async (key, value) => { stored.set(key, value); }, delete: async (key) => { stored.delete(key); } }, accountSecrets: { get: async (key) => secrets[key] } };
    const [first, second] = [await clientOf(ctx, "keeper"), await clientOf(ctx, "keeper.aaaaaa")];
    await first.keep();
    await second.keep();
    assert.deepEqual([await first.read(), await second.read(), await second.refreshed()], ["one", "two", 7]);
  } finally { PROVIDERS.splice(PROVIDERS.indexOf(provider), 1); }
  for (let count = 2; count < 20; count += 1) assert.equal((await connect({ key: KEY, project: orion, separate: true })).connected, true);
  const full = await connect({ key: KEY, project: orion, separate: true });
  assert.deepEqual([full.status, full.error], [409, "Social can keep 20 keys. Disconnect one first."]);
  assert.equal((await connect({ key: KEY, project: orion })).connected, true, "a saved key can still be replaced");
});

test("keys are renewed for every connection, each with its own date", async () => {
  const stored = new Map([["connections", { "instagram.aaaaaa": { name: "Beacon" } }], ["uses", { [beacon]: { instagram: "instagram.aaaaaa" } }]]);
  const secrets = { "instagram-key": "first", "instagram.aaaaaa-key": "second" };
  const provider = PROVIDERS.find(({ id }) => id === "instagram");
  const { renew } = provider;
  const ctx = { profile: { id: "p" }, storage: { get: async (key) => structuredClone(stored.get(key)) ?? null, set: async (key, value) => { stored.set(key, value); } }, accountSecrets: { get: async (name) => secrets[name], set: async (name, value) => { secrets[name] = value; } } };
  const now = Date.now();
  provider.renew = async (_ctx, key) => (key === "first" ? { key: "first-renewed", expiresAt: now + 60 * 24 * HOUR } : null);
  try { await renewKeys(ctx, now); } finally { provider.renew = renew; }
  assert.deepEqual(secrets, { "instagram-key": "first-renewed", "instagram.aaaaaa-key": "second" });
  assert.deepEqual(stored.get("renewals"), { instagram: { triedAt: now, expiresAt: now + 60 * 24 * HOUR }, "instagram.aaaaaa": { triedAt: now, expiresAt: 0 } });
});

// What 0.3.4 keeps for one key and two projects: no name, no choice, links and posts that say "zernio".
test("storage of 0.3.4 is read as it is: same key, links, posts and figures, and reading twice changes nothing", async () => {
  const date = new Date().toISOString().slice(0, 10);
  const followed = (id, handle, link) => ({ id, network: "instagram", handle, links: { zernio: link }, unlinked: [], prefer: { stats: "zernio" }, addedAt: 1 });
  const post = { id: "post-a", text: "Hello", targets: [{ id: "a", network: "instagram", handle: "atlas.app", link: "acc-instagram" }], media: [], at: inHours(48), timezone: null, options: {}, status: "scheduled", provider: "zernio", remoteId: "post-9", results: [], createdAt: 1, updatedAt: 1 };
  const saved = {
    [`project.${atlas}`]: { accounts: [followed("a", "atlas.app", "acc-instagram")] }, [`project.${beacon}`]: { accounts: [followed("b", "atlas.app", "acc-instagram")] },
    [`posts.${atlas}`]: { posts: [post] }, "history.a": { [date]: { zernio: { at: Date.now(), followers: 1234 } } }, "history.b": { [date]: { zernio: { at: Date.now(), followers: 1234 } } },
    status: { finishedAt: Date.now(), accounts: { a: { ok: true, source: "zernio" } }, error: "old" },
  };
  const stored = new Map(Object.entries(structuredClone(saved)));
  const secrets = new Map([["zernio-key", KEY]]);
  const store = { get: async (key) => structuredClone(stored.get(key)) ?? null, set: async (key, value) => { stored.set(key, structuredClone(value)); }, delete: async (key) => { stored.delete(key); }, list: async () => [...stored.keys()] };
  const state = { requests: [] };
  const ctx = { profile: { id: "p" }, plugin: { version: "0.3.6" }, storage: store, accountSecrets: { get: async (name) => secrets.get(name) ?? null, set: async (name, value) => { secrets.set(name, value); }, delete: async (name) => { secrets.delete(name); } }, fetch: fakeFetch(state), web: async () => ({ status: 200, text: "" }), schedules: { run: async () => {} }, noyau: { projects: { data: async () => null } } };
  const { services } = await import("../lib/services.js");
  const { dashboard } = await import("../lib/dashboard.js");
  const read = async () => {
    const [service] = (await services(ctx, atlas)).services;
    assert.deepEqual([service.connection, service.choices, service.held], [{ id: "zernio", name: "@atlas.app", projects: [beacon] }, [], [{ id: "zernio", name: service.held[0].name, count: 1 }]]);
    assert.equal((await dashboard(ctx, { project: atlas })).total.followers, 1234);
    await runSnapshots(ctx);
    return JSON.stringify([...stored].filter(([key]) => key !== "status").sort());
  };
  const once = await read();
  assert.equal(await read(), once);
  for (const key of Object.keys(saved).filter((name) => name !== "status")) assert.deepEqual(stored.get(key), saved[key], key);
  assert.deepEqual([...secrets], [["zernio-key", KEY]]);
  await use(ctx, "zernio", { project: beacon, connection: null });
  assert.deepEqual(stored.get(`project.${beacon}`), saved[`project.${beacon}`], "the links stay for the day it comes back");
});
