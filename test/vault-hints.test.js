// "A YouTube key is in this project's vault", then "Follow @atlas.tv?": what is suggested, and what stays put aside.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { PROVIDERS } from "../lib/providers/index.js";
import { followless, keyless, knownAccount, vaultLine, whereKnown } from "../ui-src/vault-hints.js";
import { agentsFile } from "./fake-agents.js";
import { fakeFetch } from "./fake-zernio.js";

const { permissions, contributes: { connections } } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const [project, other] = ["project-abc-0a1b2c", "project-def-0a1b2c"];
const service = (id, over = {}) => ({ id, name: id, creates: true, connected: false, networks: [id], ...over });

function bench({ networks, links = [], file = null, comments = { view: async () => ({ networks }) } } = {}) {
  const app = testPlugin(plugin, {
    permissions, accountSchedules: ["snapshots", "insights"], fetch: fakeFetch({ requests: [] }), web: async () => { throw new Error("robots"); },
    noyau: { projects: { links: () => ({ links, truncated: false }), data: async () => ({ data: file, updatedAt: file && new Date().toISOString() }) }, ...(comments ? { comments } : {}) },
  });
  return async (method, path, options) => {
    const { status, body } = await app.route(method, path, options);
    return status === 200 ? body : { status, ...body };
  };
}

test("only a service whose key Noyau can hold, not connected and not put aside, is asked about", () => {
  const services = [service("youtube"), service("x", { connected: true }), service("instagram"), service("buffer", { creates: false })];
  assert.deepEqual(keyless(services, []).map(({ id }) => id), ["youtube", "instagram"]);
  assert.deepEqual(keyless(services, ["youtube"]).map(({ id }) => id), ["instagram"]);
});

test("an account is suggested for a connected service of one network where the project follows nobody", () => {
  const services = [service("youtube", { connected: true }), service("x"), service("zernio", { connected: true, networks: ["x", "youtube"] }), service("buffer", { creates: false, connected: true, networks: ["x"] })];
  assert.deepEqual(followless(services, [{ network: "instagram" }], []).map(({ id }) => id), ["youtube"]);
  assert.deepEqual(followless(services, [{ network: "youtube" }], []), []);
  assert.deepEqual(followless(services, [], ["youtube/follow"]), []);
  assert.equal(followless(services, [], ["youtube"]).length, 1, "the key put aside says nothing of the account");
});

test("the account suggested is the project's own: its comments first, then its agents, then its folder; never one that only a service knows", () => {
  const item = (handle, over) => ({ network: "youtube", handle, files: 0, ...over });
  const all = [item("service"), item("folder", { files: 1, file: "README.md" }), item("folder2", { files: 3, file: "site.html" }), item("agents", { agents: true }), item("comments", { comments: true }), { network: "x", handle: "x", comments: true }];
  const found = (...left) => knownAccount(service("youtube"), all.filter(({ handle }) => !left.includes(handle)))?.handle;
  assert.deepEqual([found(), found("comments"), found("comments", "agents"), found("comments", "agents", "folder2"), found("comments", "agents", "folder2", "folder")], ["comments", "agents", "folder2", "folder", undefined]);
  assert.deepEqual([all[4], all[3], all[1]].map(whereKnown), ["used for this project's comments", "from your agents", "found in README.md"]);
});

test("the line reads well for every service", () => {
  assert.deepEqual(["YouTube", "Instagram", "X", "Facebook", "LinkedIn"].map((name) => vaultLine(name).split(" ")[0]), ["A", "An", "An", "A", "A"]);
  assert.equal(vaultLine("YouTube"), "A YouTube key is in this project's vault");
});

test("every service that is asked about has its connection in the manifest: Noyau answers for no other", () => {
  const known = connections.filter(({ create }) => create).map(({ id }) => id);
  for (const { id } of PROVIDERS.filter(({ creates }) => creates)) assert.ok(known.includes(id), id);
});

test("a suggestion is put aside for one project and one network, and stays so", async () => {
  const call = bench();
  const read = async (id) => (await call("GET", "/vault-hints", { query: { project: id } })).dismissed;
  assert.deepEqual(await read(project), []);
  await Promise.all(["youtube", "youtube/follow", "youtube"].map((hint) => call("PUT", "/vault-hints", { body: { project, hint } })));
  assert.deepEqual([(await read(project)).sort(), await read(other)], [["youtube", "youtube/follow"], []]);
  for (const body of [{ project, hint: "buffer" }, { project, hint: "__proto__" }, { project }, { project: "../x", hint: "youtube" }, {}]) assert.equal((await call("PUT", "/vault-hints", { body })).status, 400, JSON.stringify(body));
});

test("the accounts chosen for the comments are proposed, once, and none is added", async () => {
  const networks = [{ id: "youtube", handle: "@atlas.tv" }, { id: "x", handle: "" }, { id: "reddit", handle: "atlas" }, { id: "instagram", handle: "atlas.app" }];
  const call = bench({ networks, links: [{ url: "https://www.youtube.com/@atlas.tv", count: 2, file: "README.md" }], file: agentsFile() });
  // Not the first opening any more, which adds the accounts of the agents.
  await call("POST", "/accounts", { body: { project, items: [{ network: "telegram", handle: "Atlas_News" }] } });
  const { proposals } = await call("GET", "/proposals", { query: { project } });
  const of = (network) => proposals.filter((item) => item.network === network).map(({ handle, files, file, comments = false, agents = false }) => ({ handle, files, file, comments, agents }));
  assert.deepEqual(of("youtube"), [{ handle: "atlas.tv", files: 2, file: "README.md", comments: true, agents: false }]);
  assert.deepEqual(of("instagram"), [{ handle: "atlas.app", files: 0, file: null, comments: true, agents: true }]);
  assert.deepEqual([of("reddit"), of("x").some(({ comments }) => comments)], [[], false]);
  await call("POST", "/accounts", { body: { project, items: [{ network: "youtube", handle: "atlas.tv" }] } });
  assert.deepEqual((await call("GET", "/proposals", { query: { project } })).proposals.filter(({ network }) => network === "youtube"), []);
});

test("a Noyau without comments, or that refuses them, changes nothing to the search", async () => {
  for (const comments of [null, { view: async () => { throw new Error("not allowed"); } }]) {
    const { proposals } = await bench({ comments, links: [{ url: "https://x.com/atlas_hq", count: 1, file: "README.md" }] })("GET", "/proposals", { query: { project } });
    assert.deepEqual(proposals.map(({ network }) => network), ["x"]);
  }
});
