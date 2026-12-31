// "A YouTube key is in this project's vault", then "YouTube is connected" with the channel to add: what is suggested, and what stays put aside.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { isOwnPage } from "../lib/own-pages.js";
import { PROVIDERS } from "../lib/providers/index.js";
import { followless, keyless, knownAccount, nameless, vaultLine, whereKnown } from "../ui-src/vault-hints.js";
import { agentsFile } from "./fake-agents.js";
import { answerService, KEYS } from "./fake-services.js";
import { fakeFetch, KEY } from "./fake-zernio.js";

const { permissions, contributes: { connections } } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const [project, other] = ["project-abc-0a1b2c", "project-def-0a1b2c"];
const service = (id, over = {}) => ({ id, name: id, creates: true, connected: false, networks: [id], ...over });

function bench({ networks, links = [], file = null, truncated = false, comments = { view: async () => ({ networks }) } } = {}) {
  const app = testPlugin(plugin, {
    permissions, accountSchedules: ["snapshots", "insights"], fetch: async (url, init = {}) => { const reply = answerService(new URL(url), init.headers || {}, {}, init); return reply ? new Response(JSON.stringify(reply.body), { status: reply.status }) : fakeFetch({ requests: [] })(url, init); }, web: async () => { throw new Error("robots"); },
    noyau: { projects: { links: () => ({ links, truncated }), data: async () => ({ data: file, updatedAt: file && new Date().toISOString() }) }, ...(comments ? { comments } : {}) },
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
  const both = [service("x", { connected: true, byHandle: true }), service("twitterapis", { connected: true, byHandle: true, creates: false, networks: ["x"] })];
  assert.deepEqual([followless(both, [], []), followless(both.slice(1), [], [])].map((list) => list.map(({ id }) => id)), [["x"], ["twitterapis"]], "one line for a network, whichever key reads it");
});

test("the account suggested is the project's own: its comments first, then its agents, then a page of its own; never one that only a service or its code knows", () => {
  const item = (handle, over) => ({ network: "youtube", handle, files: 0, ...over });
  const all = [item("service"), item("code", { files: 9, file: "src/a.js" }), item("folder", { files: 1, file: "README.md", sure: true }), item("agents", { agents: true }), item("made", { playbook: true }), item("comments", { comments: true }), { network: "x", handle: "x", comments: true }];
  const found = (...left) => knownAccount(service("youtube"), all.filter(({ handle }) => !left.includes(handle)))?.handle;
  assert.deepEqual([found(), found("comments"), found("comments", "made"), found("comments", "made", "agents"), found("comments", "made", "agents", "folder")], ["comments", "made", "agents", "folder", undefined]);
  assert.deepEqual([all[5], all[4], all[3], all[2]].map(whereKnown), ["used for this project's comments", "made by this project's playbook", "from your agents", "found in README.md"]);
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
  assert.deepEqual([of("reddit"), of("x").some(({ comments }) => comments)], [[{ handle: "u/atlas", files: 0, file: null, comments: true, agents: false }], false]);
  await call("POST", "/accounts", { body: { project, items: [{ network: "youtube", handle: "atlas.tv" }] } });
  assert.deepEqual((await call("GET", "/proposals", { query: { project } })).proposals.filter(({ network }) => network === "youtube"), []);
});

test("a Noyau without comments, or that refuses them, changes nothing to the search", async () => {
  for (const comments of [null, { view: async () => { throw new Error("not allowed"); } }]) {
    const { proposals } = await bench({ comments, links: [{ url: "https://x.com/atlas_hq", count: 1, file: "README.md" }] })("GET", "/proposals", { query: { project } });
    assert.deepEqual(proposals.map(({ network }) => network), ["x"]);
  }
});

test("the project's README, its docs and the pages of its site speak for it; code, data and samples do not", () => {
  for (const file of ["README.md", "readme", "README.fr.md", "index.html", "docs/press.md", "docs/guide/start.mdx", "site/index.html", "apps/site/src/footer.jsx", "public/about.html", "src/pages/contact.vue"]) assert.equal(isOwnPage(file), true, file);
  for (const file of ["src/footer.jsx", "packages/kit/README.md", "NOTES.md", "docs/data.json", "docs/build.js", "site/data.json", "public/feed.json", "test/index.html", "docs/examples/brand.md", "site/demo.html", "docs/sample.md", "e2e/README.md", "e2e/site/index.html", "src/comments.test.js", "", null]) assert.equal(isOwnPage(file), false, String(file));
});

const link = (url, file, count = 1) => ({ url, file, count });
const search = async (options, before = async () => {}) => { const call = bench(options); await before(call); return (await call("GET", "/proposals", { query: { project } })).proposals; };
const sure = (proposals) => proposals.filter((item) => item.sure).map(({ handle }) => handle);

test("nothing found only in files is ticked, unless it is the only one of its network and a page of the project shows it", async () => {
  const invented = ["acme", "brand", "creator"].flatMap((name) => [link(`https://x.com/${name}`, "src/demo.js", 5), link(`https://www.instagram.com/${name}`, "e2e/a.spec.mjs", 2)]);
  const all = await search({ links: invented });
  assert.deepEqual([all.length, sure(all)], [6, []], "a long list of invented profiles");
  assert.deepEqual(sure(await search({ links: [link("https://x.com/acme", "src/demo.js", 9)] })), [], "the only one, in code");
  assert.deepEqual(sure(await search({ links: [link("https://x.com/atlas_hq", "README.md")] })), ["atlas_hq"]);
  assert.deepEqual(sure(await search({ links: [link("https://x.com/atlas_hq", "README.md"), link("https://x.com/acme", "src/demo.js")] })), [], "not the only one");
  assert.deepEqual(sure(await search({ links: [link("https://x.com/atlas_hq", "README.md"), link("https://www.instagram.com/acme", "src/demo.js")] })), ["atlas_hq"], "another network changes nothing");
  assert.deepEqual(sure(await search({ links: [link("https://x.com/atlas_hq", "README.md")], truncated: true })), [], "a search cut short cannot say that it is the only one");
  const [two] = await search({ links: [link("https://x.com/atlas_hq", "src/footer.jsx", 2), link("https://twitter.com/Atlas_HQ", "docs/press.md")] });
  assert.deepEqual([two.sure, two.file, two.files, "shown" in two], [true, "docs/press.md", 3, false], "one account written two ways, and the page that speaks for it is named");
});

test("the account chosen for the comments is ticked, and takes the place of one found in the folder; agents and services tick nothing", async () => {
  const links = [link("https://www.youtube.com/@other", "README.md")];
  assert.deepEqual(sure(await search({ networks: [{ id: "youtube", handle: "atlas.tv" }], links })), ["atlas.tv"]);
  const others = await search({ file: agentsFile() }, async (call) => { await call("POST", "/accounts", { body: { project, items: [{ network: "threads", handle: "atlas" }] } }); await call("PUT", "/connections/zernio", { body: { key: KEY } }); });
  assert.ok(others.length >= 3);
  assert.deepEqual(sure(others), []);
});

test("with a YouTube key, the project's channel comes first, linked to that key; an invented one never does", async () => {
  const links = [link("https://x.com/acme", "src/a.js", 9), link("https://www.instagram.com/acme", "src/a.js", 8), link("https://www.youtube.com/@atlas.tv", "README.md")];
  const connect = (call) => call("PUT", "/connections/youtube", { body: { key: KEYS.youtube, project } });
  assert.notEqual((await search({ links }))[0].network, "youtube", "no key yet");
  const [channel, ...rest] = await search({ links }, connect);
  assert.deepEqual([channel.network, channel.handle, channel.connected, channel.sure, Object.values(channel.links), rest.length], ["youtube", "atlas.tv", "YouTube", true, ["handle"], 2]);
  assert.ok(rest.every((item) => !item.connected));
  const [chosen] = await search({ networks: [{ id: "youtube", handle: "atlas.live" }], links }, connect);
  assert.deepEqual([chosen.handle, chosen.connected], ["atlas.live", "YouTube"], "the one of the comments before the one of the folder");
  const invented = await search({ links: [link("https://x.com/acme", "src/a.js", 9), link("https://www.youtube.com/@acme", "src/a.js", 8)] }, connect);
  assert.ok(invented[0].network === "x" && invented.every((item) => !item.connected), "found in code only");
  const followed = await search({ links }, async (call) => { await connect(call); await call("POST", "/accounts", { body: { project, items: [{ network: "youtube", handle: "elsewhere" }] } }); });
  assert.ok(followed.every((item) => !item.connected), "a channel is followed already");
});

const made = (url, over = {}) => ({ url, count: 0, file: null, source: "playbook", ...over });

test("a YouTube key, only a TikTok account followed, nothing in the folder, a channel made by the playbook: it is first and ticked", async () => {
  const before = async (call) => {
    await call("PUT", "/connections/youtube", { body: { key: KEYS.youtube, project } });
    await call("POST", "/accounts", { body: { project, items: [{ network: "tiktok", handle: "atlas" }] } });
  };
  const all = await search({ links: [made("https://www.youtube.com/@atlascom")] }, before);
  assert.deepEqual(all.map(({ network, handle, sure: ticked, playbook, connected, links, files, file }) => ({ network, handle, ticked, playbook, connected, links: Object.values(links), files, file })), [{ network: "youtube", handle: "atlascom", ticked: true, playbook: true, connected: "YouTube", links: ["handle"], files: 0, file: null }]);
  const call = bench({ links: [made("https://www.youtube.com/@atlascom")] });
  await before(call);
  assert.deepEqual((await call("GET", "/accounts", { query: { project } })).accounts.map(({ network }) => network), ["tiktok"], "nothing is added by itself");
});

test("a profile made by a playbook is proposed first and ticked on every network, whatever the folder holds, unless it is followed", async () => {
  const links = [made("https://www.tiktok.com/@atlas"), made("https://www.instagram.com/atlas.app", { count: 2, file: "src/a.js" }), link("https://x.com/acme", "src/a.js", 9), link("https://www.instagram.com/acme", "README.md", 5)];
  const all = await search({ links, truncated: true });
  assert.deepEqual(all.map(({ handle, sure: ticked, file }) => [handle, ticked, file]), [["atlas", true, null], ["atlas.app", true, "src/a.js"], ["acme", false, "src/a.js"], ["acme", false, "README.md"]]);
  const left = await search({ links }, (call) => call("POST", "/accounts", { body: { project, items: [{ network: "tiktok", handle: "atlas" }] } }));
  assert.ok(left.every(({ network }) => network !== "tiktok"));
  const [merged] = await search({ links: [link("https://www.tiktok.com/@Atlas", "src/a.js", 3), made("https://www.tiktok.com/@atlas")] });
  assert.deepEqual([merged.files, merged.file, merged.sure, merged.playbook], [3, "src/a.js", true, true], "found both ways, one entry");
});

test("the handle is asked only for a key that reads any account, where nothing sure is known and nobody is followed", () => {
  const services = [service("youtube", { connected: true, byHandle: true }), service("instagram", { connected: true }), service("x", { byHandle: true })];
  const asked = (accounts, proposals) => nameless(services, accounts, proposals).map(({ id }) => id);
  assert.deepEqual(asked([], []), ["youtube"]);
  assert.deepEqual(asked([], [{ network: "youtube", handle: "invented", files: 3, file: "src/a.js" }]), ["youtube"], "one found in code only");
  assert.deepEqual(asked([], [{ network: "youtube", handle: "atlas", playbook: true }]), []);
  assert.deepEqual(asked([{ network: "youtube" }], []), []);
});

test("the page can ask which keys are there, and nothing more: no key, no opening of the project", async () => {
  const call = bench({ file: agentsFile() });
  assert.deepEqual(await call("GET", "/connected", { query: { project } }), { connected: [] });
  await call("PUT", "/connections/youtube", { body: { key: KEYS.youtube, project } });
  const reply = await call("GET", "/connected", { query: { project } });
  assert.deepEqual([reply.connected.length, reply.connected[0].split(".")[0], JSON.stringify(reply).includes(KEYS.youtube)], [1, "youtube", false]);
  assert.deepEqual((await call("GET", "/connected", { query: { project: other } })).connected, [], "a key of one project alone");
  assert.equal((await call("GET", "/connected", { query: { project: "../x" } })).status, 400);
});
