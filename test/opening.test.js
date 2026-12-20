// Opening a project: the accounts its agents list are added once, and an update of the plugin asks for one run.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { dayOf } from "../lib/stats.js";
import { agentsFile } from "./fake-agents.js";
import { fakeFetch, KEY } from "./fake-zernio.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const today = dayOf(Date.now());
const listed = [["instagram", "atlas.app"], ["telegram", "Atlas_News"], ["x", "somebody_else"]];

// `state.file`: what the agents wrote, `state.broken`: the message of Noyau, `state.version`: of the plugin. `state.runs` holds the force of each run.
function bench(state = {}) {
  Object.assign(state, { requests: [], runs: [], version: "1.0.0", ...state });
  const versioned = (handler) => (request, ctx) => handler(request, { ...ctx, plugin: { id: "test", version: state.version } });
  const app = testPlugin({
    ...plugin,
    routes: Object.fromEntries(Object.entries(plugin.routes).map(([path, handler]) => [path, versioned(handler)])),
    schedules: { ...plugin.schedules, snapshots: async (ctx) => { state.runs.push((await ctx.storage.get("status")).force); await plugin.schedules.snapshots(ctx); } },
  }, {
    permissions, accountSchedules: ["snapshots", "insights"], fetch: fakeFetch(state), web: async () => { throw new Error("robots"); },
    noyau: { projects: {
      links: () => ({ links: state.links || [], truncated: false }),
      data: async ({ projectId }) => {
        await new Promise((resolve) => { setTimeout(resolve, 5); });
        if (state.broken) throw new Error(state.broken);
        return projectId === project && state.file ? { data: structuredClone(state.file), updatedAt: new Date().toISOString() } : { data: null, updatedAt: null };
      },
    } },
  });
  const call = async (method, path, options) => (await app.route(method, path, options)).body;
  return {
    app, state, call,
    board: () => call("GET", "/dashboard", { query: { project } }),
    rows: async () => (await call("GET", "/accounts", { query: { project } })).accounts,
    found: () => call("GET", "/proposals", { query: { project } }),
    remove: ({ id }) => call("DELETE", `/accounts/${id}`, { query: { project } }),
  };
}
const names = (accounts) => accounts.map(({ network, handle }) => [network, handle]);

test("the first opening adds the accounts of the agents, reads them at once and says where they come from", async () => {
  const { board, rows, state, call } = bench({ file: agentsFile() });
  const data = await board();
  assert.deepEqual([data.accounts, data.hasData, data.fromAgents, data.total.followers], [3, true, true, 5690 + 890 + 9]);
  assert.deepEqual(names(await rows()), listed);
  await board();
  assert.deepEqual(state.runs, [false], "one run, not forced");
  // A change of the user makes the list theirs.
  await call("POST", "/accounts", { body: { project, items: [{ network: "threads", handle: "atlas" }] } });
  assert.equal((await board()).fromAgents, false);
});

test("pages that open a project together add its accounts once", async () => {
  const { board, rows, call, state } = bench({ file: agentsFile() });
  const [first, list, second] = await Promise.all([board(), rows(), call("GET", "/dashboard", { query: { project } })]);
  assert.deepEqual([first.accounts, list.length, second.accounts, state.runs.length], [3, 3, 3, 1]);
});

test("an account added by hand while the project opens is never lost", async () => {
  const { board, rows, call } = bench({ file: agentsFile() });
  await Promise.all([board(), call("POST", "/accounts", { body: { project, items: [{ network: "threads", handle: "atlas" }] } })]);
  assert.deepEqual(names(await rows()), [["threads", "atlas"]]);
});

test("an account removed by the user never comes back by itself, nor do all of them", async () => {
  const { board, rows, remove, app, call, found } = bench({ file: agentsFile() });
  await board();
  await remove((await rows())[2]);
  await app.schedule("snapshots", { as: "test" });
  await call("POST", "/refresh");
  assert.deepEqual(names(await rows()), listed.slice(0, 2));
  for (const account of await rows()) await remove(account);
  const data = await board();
  assert.deepEqual([data.accounts, data.fromAgents, await rows()], [0, false, []]);
  assert.deepEqual(names((await found()).proposals), listed);
  assert.deepEqual(await rows(), [], "offered, not added");
});

test("proposals: the missing accounts of the file, marked, one entry with the same account of the folder and of a service", async () => {
  const { call, found, state } = bench({ links: [{ url: "https://t.me/atlas_news", count: 2, file: "README.md" }] });
  await call("PUT", "/connections/zernio", { body: { key: KEY } });
  await call("POST", "/accounts", { body: { project, items: [{ network: "x", handle: "Somebody_Else" }] } });
  state.file = agentsFile();
  const { proposals, errors } = await found();
  assert.deepEqual(proposals.map(({ network, files, agents = false, links }) => [network, files, agents, links.zernio || null]), [["telegram", 2, true, null], ["instagram", 0, true, "acc-instagram"], ["x", 0, false, "acc-x"]]);
  assert.deepEqual(errors, []);
});

test("no file: nothing is added, and a file written later still counts as the first time", async () => {
  const { board, app, state } = bench();
  const data = await board();
  assert.deepEqual([data.accounts, data.fromAgents, state.runs], [0, false, []]);
  assert.ok(!Object.keys(app.storage()).some((key) => key.startsWith("project.")));
  state.file = agentsFile();
  assert.equal((await board()).accounts, 3);
});

test("a broken file adds nothing, leaves the pages usable and is told with the proposals", async () => {
  const broken = ".noyau/plugins/noyau-social.json is not valid JSON.";
  const { board, found, app, state } = bench({ broken });
  assert.equal((await board()).accounts, 0);
  assert.deepEqual([(await found()).errors, (await found()).proposals], [[broken], []]);
  state.broken = null;
  state.file = { version: 2, accounts: [] };
  assert.equal((await board()).accounts, 0);
  assert.match((await found()).errors[0], /does not have the expected form/);
  assert.ok(!Object.keys(app.storage()).some((key) => key.startsWith("project.")));
});

test("a long file fills the project up to 50 accounts and offers the others", async () => {
  const file = { version: 1, accounts: Array.from({ length: 60 }, (_, index) => ({ network: "x", handle: `atlas_${index}`, days: { [today]: { followers: index } } })) };
  file.accounts.splice(1, 0, { ...file.accounts[0], handle: "ATLAS_0" });
  const { board, found } = bench({ file });
  assert.equal((await board()).accounts, 50);
  assert.equal((await found()).proposals.length, 10);
});

test("the first opening after an update of the plugin asks for one run, not forced; the next ones ask for none", async () => {
  const { board, call, state } = bench();
  await call("PUT", "/connections/zernio", { body: { key: KEY } });
  await call("POST", "/accounts", { body: { project, items: [{ network: "instagram", handle: "atlas.app" }] } });
  await board();
  const figures = () => state.requests.filter((line) => line.includes("/metrics/"));
  assert.ok(figures().length, "read once when it was added");
  state.runs.length = 0;
  state.requests.length = 0;
  await board();
  assert.deepEqual(state.runs, []);
  state.version = "1.1.0";
  state.file = agentsFile();
  await Promise.all([board(), board()]);
  await board();
  assert.deepEqual(state.runs, [false]);
  assert.deepEqual(figures(), [], "the account was already read today");
  assert.equal((await board()).agents.error, null, "the file of the agents was read by that run");
});

test("a project without any account asks for no run after an update", async () => {
  const { board, state } = bench();
  await board();
  state.version = "1.1.0";
  await board();
  assert.deepEqual(state.runs, []);
});
