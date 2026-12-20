import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { runSnapshots } from "../lib/sync.js";
import { addDays, dayOf } from "../lib/stats.js";
import { ACCOUNTS, fakeFetch, KEY } from "./fake-zernio.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const LINKS = [
  { url: "https://www.instagram.com/atlas.app", count: 3, file: "README.md" },
  { url: "https://x.com/atlas_hq/status/1", count: 4, file: "docs/news.md" },
  { url: "https://t.me/atlas_news", count: 1, file: "src/footer.jsx" },
  { url: "https://twitter.com/Atlas_HQ", count: 1, file: "src/footer.jsx" },
  { url: "https://x.com/atlas_hq", count: 2, file: "README.md" },
];

function bench({ state = {}, web = async () => ({ status: 200, text: "" }), links = LINKS } = {}) {
  state.requests ||= [];
  const app = testPlugin(plugin, { permissions, accountSchedules: ["snapshots"], fetch: fakeFetch(state), web, noyau: { projects: { links: () => ({ links, truncated: false }) } } });
  const call = async (method, path, options) => {
    const { status, body } = await app.route(method, path, options);
    return status === 200 ? body : { status, ...body };
  };
  return { app, state, call, connect: () => call("PUT", "/connections/zernio", { body: { key: KEY } }) };
}
const linked = [{ network: "instagram", handle: "atlas.app", links: { zernio: "acc-instagram" } }, { network: "x", handle: "atlas_hq", links: { zernio: "acc-x" } }];

test("Zernio key: checked, sealed, never sent back, read-only requests", async () => {
  const { app, state, call, connect } = bench();
  assert.match((await call("PUT", "/connections/zernio", { body: { key: "wrong-key-value" } })).error, /refused the API key/);
  assert.equal((await call("GET", "/connections")).services[0].connected, false, "a refused key is not saved");
  const reply = await connect();
  assert.deepEqual(reply.services[0].accounts.map(({ network, handle, group }) => [network, handle, group]), [["instagram", "atlas.app", "Atlas"], ["x", "atlas_hq", "Atlas"]]);
  await call("POST", "/accounts", { body: { project, items: linked } });
  const everything = JSON.stringify([reply, await call("GET", "/connections"), await call("GET", "/prefs"), await call("GET", "/dashboard", { query: { project } }), await call("GET", "/accounts", { query: { project } }), app.storage()]);
  assert.ok(!everything.includes(KEY));
  assert.ok(state.requests.length && state.requests.every((line) => line.startsWith("GET ")));
  assert.equal((await call("DELETE", "/connections/zernio")).services[0].connected, false);
});

test("proposals: profile links only, one entry per account, matched with Zernio, nothing added", async () => {
  const { call, connect } = bench();
  await connect();
  const { proposals } = await call("GET", "/proposals", { query: { project } });
  assert.deepEqual(proposals.map(({ network, handle, files, links }) => [network, handle, files, links.zernio]), [
    ["instagram", "atlas.app", 3, "acc-instagram"], ["telegram", "atlas_news", 1, undefined], ["x", "Atlas_HQ", 3, "acc-x"],
  ]);
  assert.deepEqual((await call("GET", "/accounts", { query: { project } })).accounts, []);
  await call("POST", "/accounts", { body: { project, items: linked } });
  assert.deepEqual((await call("GET", "/proposals", { query: { project } })).proposals.map(({ network }) => network), ["telegram"]);
});

test("accounts: add, edit, remove, refuse duplicates and bad handles, per project and per Noyau account", async () => {
  const { app, call } = bench();
  await call("POST", "/accounts", { body: { project, items: [{ network: "telegram", handle: "@atlas_news" }] } });
  assert.equal((await call("POST", "/accounts", { body: { project, items: [{ network: "telegram", handle: "Atlas_News" }] } })).status, 409);
  assert.equal((await call("POST", "/accounts", { body: { project, items: [{ network: "x", handle: "not a handle" }] } })).status, 400);
  assert.equal((await call("POST", "/accounts", { body: { project: "../x", items: [{ network: "x", handle: "atlas" }] } })).status, 400);
  const { accounts: [account] } = await call("GET", "/accounts", { query: { project } });
  const edited = await call("PATCH", `/accounts/${account.id}`, { body: { project, network: "telegram", handle: "atlas_daily" } });
  assert.equal(edited.accounts[0].handle, "atlas_daily");
  assert.deepEqual((await call("GET", "/accounts", { query: { project: "project-xyz-0a1b2c" } })).accounts, []);
  assert.deepEqual((await app.route("GET", "/accounts", { query: { project }, as: "sam" })).body.accounts, []);
  assert.deepEqual((await call("DELETE", `/accounts/${account.id}`, { query: { project } })).accounts, []);
  assert.ok(!Object.keys(app.storage()).some((key) => key.startsWith("history.")));
});

test("dashboard: 2 accounts and 31 days give followers, engagement, deltas at 7 and 30 days, filter and chart", async () => {
  const { call, connect } = bench();
  assert.deepEqual((({ accounts, hasData, connected }) => ({ accounts, hasData, connected }))(await call("GET", "/dashboard", { query: { project } })), { accounts: 0, hasData: false, connected: false });
  await connect();
  await call("POST", "/accounts", { body: { project, items: linked } });
  const week = await call("GET", "/dashboard", { query: { project, compare: "7", range: "30" } });
  assert.equal(week.total.followers, 1800);
  assert.equal(week.total.followersDelta.value, 70 - 35);
  // Instagram 80 interactions for 1000 views, X 15 for 500, a day.
  assert.ok(Math.abs(week.total.engagement - 95 / 1500) < 1e-9);
  assert.ok(week.total.engagementDelta.value > 0);
  assert.deepEqual(week.cards.map(({ network, followers, followersDelta, source }) => [network, followers, followersDelta.value, source]), [["instagram", 1300, 70, "Zernio"], ["x", 500, -35, "Zernio"]]);
  assert.equal(week.series.length, 30);
  assert.equal(week.series.at(-1).followers, 1800);
  assert.deepEqual(week.sync.running, false);
  const month = await call("GET", "/dashboard", { query: { project, compare: "30", range: "90", network: "x" } });
  assert.equal(month.total.followersDelta.value, -150);
  assert.ok(Math.abs(month.total.followersDelta.percent + 150 / 650) < 1e-9);
  assert.deepEqual(month.cards.map(({ handles }) => handles), [["atlas_hq"]]);
  assert.equal(month.series.length, 31, "the chart starts with the first known day");
});

test("missed days in Zernio do not break the deltas", async () => {
  const { call, connect } = bench({ state: { missing: [7, 8] } });
  await connect();
  await call("POST", "/accounts", { body: { project, items: linked.slice(0, 1) } });
  const { total } = await call("GET", "/dashboard", { query: { project } });
  assert.equal(total.followersDelta.value, 90, "9 days earlier is the nearest earlier snapshot");
});

test("one snapshot a day: a second run reads nothing, the next day reads again, a refresh always does", async () => {
  const { app, state, call, connect } = bench();
  await connect();
  await call("POST", "/accounts", { body: { project, items: linked } });
  state.requests.length = 0;
  await app.schedule("snapshots", { as: "test" });
  assert.deepEqual(state.requests, []);
  await call("POST", "/refresh");
  assert.ok(state.requests.length);
  const history = Object.entries(app.storage()).find(([key]) => key.startsWith("history."))[1];
  assert.equal(Object.keys(history).length, 31);
  const today = history[dayOf(Date.now())].zernio;
  assert.ok(today.at && today.followers && history[addDays(dayOf(Date.now()), -30)].zernio.followers);
});

test("public page: used without Zernio, keeps its source, and a refusal explains the next step", async () => {
  const { call } = bench({ web: async (url) => { if (!url.startsWith("https://t.me/")) throw new Error("robots"); return { status: 200, text: `<div class="tgme_page_extra">2 500 subscribers</div>` }; } });
  await call("POST", "/accounts", { body: { project, items: [{ network: "telegram", handle: "atlas_news" }, { network: "instagram", handle: "atlas.app" }] } });
  const board = await call("GET", "/dashboard", { query: { project } });
  const telegram = board.cards.find(({ network }) => network === "telegram");
  assert.deepEqual([telegram.followers, telegram.source, telegram.followersDelta, telegram.engagement], [2500, "Public page", null, null]);
  const instagram = board.cards.find(({ network }) => network === "instagram");
  assert.deepEqual([instagram.errors, instagram.note], [[], "Needs a connected service"]);
});

test("Zernio failures keep the saved figures and say what to do, without Zernio's own text", async () => {
  const { state, call, connect } = bench();
  await connect();
  await call("POST", "/accounts", { body: { project, items: linked } });
  // The first opening asks for a run of its own: opening.test.js.
  await call("GET", "/dashboard", { query: { project } });
  state.status = 500;
  await call("POST", "/refresh");
  const board = await call("GET", "/dashboard", { query: { project } });
  assert.equal(board.total.followers, 1800);
  assert.match(board.sync.error, /Zernio did not answer correctly \(500\)/);
  assert.ok(!JSON.stringify(board).includes("internal detail"));
});

test("a busy Zernio is tried again; a plan without analytics still gives interactions", async () => {
  const waits = [];
  const state = { status: 429, requests: [] };
  const { app, call, connect } = bench({ state: { requests: [] } });
  await connect();
  await call("POST", "/accounts", { body: { project, items: linked } });
  const stored = new Map(Object.entries(structuredClone(app.storage())));
  const ctx = {
    storage: { get: async (key) => stored.get(key) ?? null, set: async (key, value) => { stored.set(key, value); }, delete: async (key) => { stored.delete(key); }, list: async () => [...stored.keys()] },
    accountSecrets: { get: async () => KEY }, fetch: fakeFetch(state), web: {},
  };
  stored.set("status", { force: true });
  await runSnapshots(ctx, { wait: async (ms) => { waits.push(ms); state.status = null; state.noAnalytics = true; } });
  assert.deepEqual(waits, [20_000]);
  assert.match(Object.values(stored.get("status").accounts)[0].error, /does not include follower counts/);
  assert.deepEqual(stored.get("status").errors, {});
});

test("an account lost by Zernio says so; an account added during a run is read by the same run", async () => {
  const { state, call, connect } = bench();
  await connect();
  state.accounts = [{ ...ACCOUNTS[0], needsReconnection: true }];
  await call("POST", "/accounts", { body: { project, items: linked } });
  const { accounts } = await call("GET", "/accounts", { query: { project } });
  assert.match(accounts[0].status.error, /Reconnect it in Zernio/);
  assert.match(accounts[1].status.error, /no longer connected to Zernio/);
});

test("a request made during a run starts it over", async () => {
  const stored = new Map([["project.p", { accounts: [{ id: "a", network: "telegram", handle: "atlas_news", links: {}, prefer: {} }] }]]);
  const read = [];
  const ctx = {
    storage: { get: async (key) => structuredClone(stored.get(key) ?? null), set: async (key, value) => { stored.set(key, structuredClone(value)); }, delete: async () => {}, list: async () => [...stored.keys()] },
    accountSecrets: { get: async () => null },
    web: { read: async (url) => {
      read.push(url);
      if (read.length === 1) {
        stored.get("project.p").accounts.push({ id: "b", network: "telegram", handle: "atlas_daily", links: {}, prefer: {} });
        stored.set("status", { ...stored.get("status"), again: true });
      }
      return { status: 200, text: `<div class="tgme_page_extra">10 subscribers</div>` };
    } },
  };
  await runSnapshots(ctx);
  assert.deepEqual(read, ["https://t.me/atlas_news", "https://t.me/atlas_daily"]);
  assert.equal(stored.get("status").startedAt, undefined);
});

const plain = [{ network: "instagram", handle: "Atlas.App" }, { network: "x", handle: "atlas_hq" }, { network: "threads", handle: "atlas" }];
const refusing = async () => { throw new Error("robots"); };
const read = (call, id = project) => call("GET", "/accounts", { query: { project: id } }).then(({ accounts }) => accounts);

test("connecting a service links the accounts already followed, in every project, and reads them", async () => {
  const other = "project-xyz-0a1b2c";
  const { app, call, connect } = bench({ web: refusing });
  await call("POST", "/accounts", { body: { project, items: plain } });
  await call("POST", "/accounts", { body: { project: other, items: plain.slice(1, 2) } });
  assert.deepEqual((await read(call)).map(({ status }) => [status.error, status.note]), plain.map(() => [undefined, "Needs a connected service"]));
  await connect();
  const accounts = await read(call);
  assert.deepEqual(accounts.map(({ links }) => links), [{ zernio: "acc-instagram" }, { zernio: "acc-x" }, {}]);
  assert.deepEqual(accounts.map(({ status }) => [status.ok, status.note]), [[true, undefined], [true, undefined], [false, "Zernio does not have this account"]]);
  assert.deepEqual((await read(call, other)).map(({ links }) => links), [{ zernio: "acc-x" }]);
  assert.equal((await call("GET", "/dashboard", { query: { project } })).total.followers, 1800);
  assert.deepEqual((await app.route("GET", "/accounts", { query: { project }, as: "sam" })).body.accounts, []);
});

test("each update links what the service has since gained, and adds nothing to the project", async () => {
  const { app, state, call, connect } = bench({ web: refusing });
  state.accounts = [ACCOUNTS[0]];
  await connect();
  await call("POST", "/accounts", { body: { project, items: plain.slice(1) } });
  assert.deepEqual((await read(call)).map(({ links }) => links), [{}, {}]);
  state.accounts = ACCOUNTS;
  await app.schedule("snapshots", { as: "test" });
  assert.deepEqual((await read(call)).map(({ handle, links }) => [handle, links]), [["atlas_hq", { zernio: "acc-x" }], ["atlas", {}]]);
});

test("a link chosen by the user, and the choice of none, are never changed", async () => {
  const { app, state, call, connect } = bench({ web: refusing });
  state.accounts = [...ACCOUNTS, { ...ACCOUNTS[1], id: "acc-other", username: "atlas_labs" }];
  await connect();
  await call("POST", "/accounts", { body: { project, items: [{ ...plain[0], links: { zernio: null } }, { ...plain[1], links: { zernio: "acc-other" }, prefer: { stats: "zernio" } }] } });
  const check = async () => {
    const [none, other] = await read(call);
    assert.deepEqual([none.links, other.links, other.prefer], [{}, { zernio: "acc-other" }, { stats: "zernio" }]);
    assert.equal(none.status.note, "Not linked to Zernio");
  };
  await check();
  await app.schedule("snapshots", { as: "test" });
  await connect();
  await check();
  // Unlinked later, then linked again by hand.
  const [, { id, network, handle }] = await read(call);
  await call("PATCH", `/accounts/${id}`, { body: { project, network, handle, links: { zernio: null } } });
  await call("POST", "/refresh");
  assert.deepEqual((await read(call))[1].links, {});
  await call("PATCH", `/accounts/${id}`, { body: { project, network, handle, links: { zernio: "acc-x" } } });
  assert.deepEqual((await read(call))[1].links, { zernio: "acc-x" });
});

test("two matching accounts in a service are left to the user; another kind of page is not a match", async () => {
  const { state, call, connect } = bench({ web: refusing });
  state.accounts = [ACCOUNTS[1], { ...ACCOUNTS[1], id: "acc-x-2", profileId: "profile-2" }, { ...ACCOUNTS[1], id: "acc-in", platform: "linkedin", username: "in/atlas" }];
  await connect();
  await call("POST", "/accounts", { body: { project, items: [plain[1], { network: "linkedin", handle: "company/atlas" }] } });
  assert.deepEqual((await read(call)).map(({ links, status }) => [links, status.note]), [[{}, "Several matches in Zernio: choose one"], [{}, "Zernio does not have this account"]]);
});

test("a service that does not answer is not said to lack the account; once disconnected, the account needs one again", async () => {
  const { state, call, connect } = bench({ web: refusing });
  await connect();
  await call("POST", "/accounts", { body: { project, items: plain.slice(2) } });
  state.status = 500;
  await call("POST", "/refresh");
  const [{ status }] = await read(call);
  assert.match(status.error, /Zernio did not answer correctly \(500\)/);
  assert.equal(status.note, undefined);
  state.status = null;
  await call("DELETE", "/connections/zernio");
  assert.equal((await read(call))[0].status.note, "Needs a connected service");
});
