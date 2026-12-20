import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { PROVIDERS, servingAll } from "../lib/providers/index.js";
import { snapshots } from "../lib/stats.js";
import { ABILITIES } from "../ui-src/abilities.js";
import example from "./example-service.js";
import { fakeFetch, KEY } from "./fake-zernio.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const DAY = 86_400_000;
const today = new Date().toISOString().slice(0, 10);

// A second service that publishes too, in memory.
function rival() {
  const held = [];
  const reply = (post, remoteId) => ({ remoteId, ownId: post.id, status: "scheduled", text: post.text, at: post.at, media: post.media, results: post.targets.map(({ link, network }) => ({ link, network, status: "pending", url: null, error: null })) });
  return { held, service: {
    id: "rival", name: "Rival", site: "https://example.org", description: "Publishes too.", networks: ["x", "telegram"], can: ["stats", "publish"], credential: { label: "token", hint: "" },
    connect: () => ({
      verify: async () => {},
      accounts: async () => [{ id: "urn:rival:x", network: "x", handle: "atlas_hq", name: "Atlas", group: null, followers: 777, lost: false }, { id: "urn:rival:tg", network: "telegram", handle: "atlas_news", name: "News", group: null, followers: 40, lost: false }],
      stats: async (ids) => ({ rows: ids.map((id) => ({ account: id, date: today, followers: id === "urn:rival:x" ? 777 : 40 })), limited: false }),
      check: async () => [], find: async () => null,
      schedule: async (post) => { const item = reply(post, `r${held.length + 1}`); held.push(item); return item; },
      change: async (post) => { const item = reply(post, post.remoteId); held[held.findIndex(({ remoteId }) => remoteId === post.remoteId)] = item; return item; },
      cancel: async (id) => { held.splice(held.findIndex(({ remoteId }) => remoteId === id), 1); },
      one: async (id) => held.find(({ remoteId }) => remoteId === id) || null,
      list: async () => [...held],
    }),
  } };
}

async function bench(t, ...services) {
  const own = PROVIDERS.length;
  PROVIDERS.push(...services);
  t.after(() => PROVIDERS.splice(own));
  const state = { requests: [] };
  const zernio = fakeFetch(state);
  const other = { "/v1/me": {}, "/v1/accounts": [{ id: "e1", username: "atlas_hq", followers: 600 }], "/v1/followers": [{ id: "e1", date: today, followers: 600 }] };
  const app = testPlugin(plugin, {
    permissions: [...permissions, "network:api.example.com"], accountSchedules: ["snapshots"], noyau: { projects: { links: () => ({ links: [], truncated: false }) } }, web: async () => ({ status: 200, text: "" }),
    fetch: async (url, init) => (new URL(url).hostname === "api.example.com" ? new Response(JSON.stringify(other[new URL(url).pathname]), { status: init.headers.authorization === "Bearer good-key-123" ? 200 : 401 }) : zernio(url, init)),
  });
  const call = async (method, path, options) => { const { status, body } = await app.route(method, path, options); return status === 200 ? body : { status, ...body }; };
  await call("PUT", "/connections/zernio", { body: { key: KEY } });
  return { app, call, state, body: (more) => ({ body: { project, ...more } }) };
}

test("the README shows the tested example, and every service describes itself", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.ok(readme.includes(readFileSync(new URL("./example-service.js", import.meta.url), "utf8").trim()));
  for (const service of [...PROVIDERS, example]) {
    assert.match(service.id, /^[a-z][a-z0-9-]*$/);
    assert.ok(service.name && service.site.startsWith("https://") && service.description && service.networks.length && service.credential.label);
    assert.ok(service.can.every((ability) => ABILITIES[ability]));
  }
});

test("a second service: connected, proposed once per account, and its figures chosen for one account", async (t) => {
  const { call, app, body } = await bench(t, example);
  const refused = await call("PUT", "/connections/example", { body: { key: "wrong-key-123" } });
  assert.deepEqual([refused.status, refused.error], [422, "Example refused the API key."]);
  const { services } = await call("PUT", "/connections/example", { body: { key: "good-key-123" } });
  assert.deepEqual(services.filter(({ connected }) => connected).map(({ id, connected, accounts }) => [id, connected, accounts.length]), [["zernio", true, 2], ["example", true, 1]]);
  assert.ok(!JSON.stringify([services, app.storage()]).includes("good-key-123"));

  const { proposals } = await call("GET", "/proposals", { query: { project } });
  const x = proposals.find(({ network }) => network === "x");
  assert.deepEqual([proposals.length, x.links, x.services.map(({ name }) => name)], [2, { zernio: "acc-x", example: "e1" }, ["Zernio", "Example"]]);

  const { accounts: [account] } = await call("POST", "/accounts", body({ items: [{ network: "x", handle: "atlas_hq", links: x.links }] }));
  const followers = async () => { const { cards: [card] } = await call("GET", "/dashboard", { query: { project } }); return [card.followers, card.source]; };
  assert.deepEqual(await followers(), [500, "Zernio"]);
  const { accounts: [chosen] } = await call("PATCH", `/accounts/${account.id}`, body({ network: "x", handle: "atlas_hq", prefer: { stats: "example" } }));
  assert.deepEqual([chosen.links, chosen.prefer], [x.links, { stats: "example" }]);
  assert.deepEqual(await followers(), [600, "Example"]);

  // Without the service, the account goes back to the other one. Its link stays for when it is connected again.
  await call("DELETE", "/connections/example");
  await call("POST", "/refresh");
  assert.equal((await call("GET", "/accounts", { query: { project } })).accounts[0].status.source, "zernio");
  assert.equal((await call("PATCH", `/accounts/${account.id}`, body({ network: "x", handle: "atlas_hq", links: { example: null } }))).accounts[0].prefer.stats, undefined);
  assert.equal((await call("PATCH", `/accounts/${account.id}`, body({ network: "x", handle: "atlas_hq", links: { nothing: "a" } }))).status, 404);
  assert.deepEqual((await call("PATCH", `/accounts/${account.id}`, body({ network: "telegram", handle: "atlas_hq" }))).accounts[0].links, {}, "another network: nothing is linked any more");
});

test("posts go to the service chosen for the account, stay there, and never mix two services", async (t) => {
  const { held, service } = rival();
  const { call, state, body } = await bench(t, service);
  await call("PUT", "/connections/rival", { body: { key: "rival-key-123" } });
  const { accounts } = await call("POST", "/accounts", body({ items: [
    { network: "x", handle: "atlas_hq", links: { zernio: "acc-x", rival: "urn:rival:x" }, prefer: { publish: "rival" } },
    { network: "instagram", handle: "atlas.app", links: { zernio: "acc-instagram" } },
    { network: "telegram", handle: "atlas_news", links: { rival: "urn:rival:tg" } },
  ] }));
  const id = Object.fromEntries(accounts.map((account) => [account.network, account.id]));
  const at = new Date(Date.now() + 2 * DAY).toISOString();
  const plan = async (networks, more) => {
    const { post } = await call("POST", "/posts", body({ text: "Hello", media: [{ type: "image", url: "https://example.com/a.jpg" }], accounts: networks.map((network) => id[network]), at, ...more }));
    return { draft: post, ...await call("POST", `/posts/${post.id}/schedule`, body()) };
  };
  const first = await plan(["x"]);
  assert.deepEqual([first.post.status, first.post.service, held.length, state.posts?.length || 0], ["scheduled", "Rival", 1, 0]);
  // The common service wins over the choice of one account.
  const both = await plan(["x", "instagram"]);
  assert.deepEqual([both.post.service, state.posts.length, held.length], ["Zernio", 1, 1]);
  assert.match((await plan(["instagram", "telegram"])).error, /different services \(Zernio, Rival\)\. Make one post for each/);

  // The choice changes: the post already planned stays where it is.
  await call("PATCH", `/accounts/${id.x}`, body({ network: "x", handle: "atlas_hq", prefer: { publish: "zernio" } }));
  const later = new Date(Date.now() + 3 * DAY).toISOString();
  assert.equal((await call("POST", `/posts/${first.post.id}/move`, body({ at: later }))).post.at, later);
  assert.deepEqual([held[0].at, state.posts.length], [later, 1]);
  const window = { from: new Date().toISOString(), to: new Date(Date.now() + 10 * DAY).toISOString() };
  held.push({ ...held[0], remoteId: "made-there", ownId: null, text: "Made in Rival" });
  const { posts, error } = await call("POST", "/calendar/sync", body(window));
  assert.deepEqual([error, posts.filter(({ status }) => status === "scheduled").map(({ text, service: name, external }) => [text, name, external])], [null, [["Hello", "Zernio", false], ["Hello", "Rival", false], ["Made in Rival", "Rival", true]]]);

  // Disconnected: its posts stay as they were, and cannot change from here.
  await call("DELETE", "/connections/rival");
  assert.match((await call("POST", `/posts/${first.post.id}/cancel`, body())).error, /Connect Rival again/);
  assert.equal((await call("POST", "/calendar/sync", body(window))).posts.find(({ id: key }) => key === first.post.id).status, "scheduled");
  await call("PUT", "/connections/rival", { body: { key: "rival-key-123" } });
  assert.equal((await call("POST", `/posts/${first.post.id}/cancel`, body())).post.status, "cancelled");
  assert.deepEqual(held.map(({ remoteId }) => remoteId), ["made-there"]);
});

test("serving: the choice first, then any connected service; the chosen figures win for a day read twice", (t) => {
  const { service } = rival();
  const own = PROVIDERS.length;
  PROVIDERS.push(service);
  t.after(() => PROVIDERS.splice(own));
  const account = { links: { zernio: "a", rival: "b" }, prefer: { stats: "rival" } };
  assert.deepEqual(servingAll(account, "stats", ["zernio", "rival"]), ["rival", "zernio"]);
  assert.deepEqual(servingAll(account, "posts", ["zernio", "rival"]), ["zernio"]);
  assert.deepEqual(servingAll(account, "stats", ["zernio"]), ["zernio"]);
  assert.deepEqual(servingAll({ links: {} }, "stats", ["zernio"]), []);
  const history = { [today]: { web: { at: 1, followers: 1 }, zernio: { at: 1, followers: 2, likes: 5 }, rival: { at: 1, followers: 3 } } };
  assert.deepEqual([null, "rival"].map((first) => snapshots(history, first)[0].followers.value), [2, 3]);
  assert.equal(snapshots(history, "rival")[0].likes.value, 5);
});
