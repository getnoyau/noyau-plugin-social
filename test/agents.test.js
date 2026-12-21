import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { readFile } from "../lib/agents.js";
import { addDays, dayOf } from "../lib/stats.js";
import { agentsFile } from "./fake-agents.js";
import { aiAnswer } from "./fake-insights.js";
import { fakeFetch, KEY } from "./fake-zernio.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const DAY = 86_400_000;
const today = dayOf(Date.now());

// `state.file`: what the agents wrote, `state.updatedAt`: when, `state.broken`: the message of Noyau, `state.page`: the public page.
function bench(state = {}) {
  state.requests ||= [];
  const app = testPlugin(plugin, {
    permissions, accountSchedules: ["snapshots", "insights"], fetch: fakeFetch(state), ai: (input) => JSON.stringify(aiAnswer(input)),
    web: async () => { if (!state.page) throw new Error("robots"); return { status: 200, text: state.page }; },
    noyau: { projects: { data: ({ projectId }) => {
      if (state.broken) throw new Error(state.broken);
      return projectId === project && state.file ? { data: structuredClone(state.file), updatedAt: new Date(state.updatedAt ?? Date.now() - 3_600_000).toISOString() } : { data: null, updatedAt: null };
    } } },
  });
  const call = async (method, path, options) => (await app.route(method, path, options)).body;
  return {
    app, call,
    add: (items) => call("POST", "/accounts", { body: { project, items } }),
    rows: async () => (await call("GET", "/accounts", { query: { project } })).accounts,
    board: (query) => call("GET", "/dashboard", { query: { project, ...query } }),
    connect: () => call("PUT", "/connections/zernio", { body: { key: KEY } }),
  };
}
const followed = [{ network: "instagram", handle: "Atlas.App" }, { network: "telegram", handle: "atlas_news" }];

test("without any service, the whole history of the file gives totals, deltas and the chart from day one", async () => {
  const { add, rows, board } = bench({ file: agentsFile() });
  await add(followed);
  assert.deepEqual((await rows()).map(({ status }) => [status.ok, status.source, status.note, status.error]), followed.map(() => [true, "agents", undefined, undefined]));
  const data = await board({ compare: "30", range: "90" });
  assert.deepEqual([data.total.followers, data.total.followersDelta.value, data.connected], [5690 + 890, 330, false]);
  assert.equal(data.series.length, 70);
  assert.ok(data.total.engagement > 0);
  assert.deepEqual(data.cards.map(({ source, errors, note }) => [source, errors, note]), [["From your agents", [], null], ["From your agents", [], null]]);
  assert.deepEqual([data.agents.source, data.agents.old, data.agents.error], ["Atlas metrics", false, null]);
  assert.deepEqual(data.rows.map(({ sources }) => sources), followed.map(() => ["From your agents"]));
  assert.ok(data.rows.every((row) => row.followers > 0) && data.rows.some((row) => row.views > 0), "each account has its own figures for the period");
  // A project without a file says nothing about one.
  assert.equal((await board({ project: "project-xyz-0a1b2c" })).agents, null);
});

test("every update and Refresh read the file again: corrected days are replaced, earlier ones stay", async () => {
  const state = { file: agentsFile() };
  const { app, add, call, board } = bench(state);
  await add(followed.slice(0, 1));
  state.file = { version: 1, source: "Atlas metrics", accounts: [{ network: "instagram", handle: "atlas.app", days: { [today]: { followers: 7000 } } }] };
  await app.schedule("snapshots", { as: "test" });
  const data = await board({ range: "90" });
  assert.deepEqual([data.total.followers, data.series.length], [7000, 70]);
  const history = Object.entries(app.storage()).find(([key]) => key.startsWith("history."))[1];
  assert.deepEqual(Object.keys(history[today].agents).sort(), ["at", "followers"]);
  state.file.accounts[0].days[today].followers = 7100;
  await call("POST", "/refresh");
  assert.equal((await board()).total.followers, 7100);
});

test("a connected service comes before the file, the file before the public page", async () => {
  const state = { file: agentsFile(), page: `<div class="tgme_page_extra">42 subscribers</div>` };
  const { add, rows, board, connect } = bench(state);
  await add(followed);
  assert.equal((await board({ network: "telegram" })).total.followers, 890);
  await connect();
  assert.deepEqual((await rows()).map(({ links, status }) => [links, status.source]), [[{ zernio: "acc-instagram" }, "zernio"], [{}, "agents"]]);
  assert.equal((await board({ network: "instagram" })).total.followers, 1300);
});

test("an old file is said to be old; the public page then takes over when it can be read", async () => {
  const state = { file: agentsFile(Date.now() - 5 * DAY), updatedAt: Date.now() - 5 * DAY };
  const { add, call, rows, board } = bench(state);
  await add(followed);
  const data = await board();
  assert.deepEqual([data.agents.old, data.total.followers], [true, 5690 + 890]);
  assert.deepEqual((await rows()).map(({ status }) => status.source), ["agents", "agents"]);
  state.page = `<div class="tgme_page_extra">42 subscribers</div>`;
  await call("POST", "/refresh");
  assert.deepEqual([(await rows())[1].status.source, (await board({ network: "telegram" })).total.followers], ["web", 42]);
});

test("a file that cannot be read says why, keeps the figures, and stops nothing else", async () => {
  const state = { file: agentsFile() };
  const { add, call, rows, board } = bench(state);
  await add([...followed, { network: "threads", handle: "atlas" }]);
  state.broken = ".noyau/plugins/noyau-social.json is not valid JSON.";
  await call("POST", "/refresh");
  let data = await board();
  assert.deepEqual([data.agents.error, data.total.followers, data.sync.error], [state.broken, 6580, null]);
  assert.equal((await rows())[2].status.note, "Needs a connected service");
  state.broken = "ECONNREFUSED 127.0.0.1:4317";
  await call("POST", "/refresh");
  data = await board();
  assert.equal(data.agents.error, "The figures of your agents could not be read. The next update will try again.");
  state.broken = null;
  state.file = { version: 2, accounts: [] };
  await call("POST", "/refresh");
  assert.match((await board()).agents.error, /does not have the expected form/);
  state.file = null;
  await call("POST", "/refresh");
  assert.deepEqual([(await board()).agents, (await rows())[0].status.note], [null, "Needs a connected service"]);
});

test("the file is not trusted: wrong types, dates, networks, links and sizes are left out", async () => {
  const now = Date.now();
  const ok = { followers: 10 };
  const long = Object.fromEntries(Array.from({ length: 900 }, (_, index) => [addDays(today, -index), ok]));
  const read = async (data) => readFile({ noyau: { projects: { data: async () => ({ data, updatedAt: new Date(now).toISOString() }) } } }, project, now);
  const file = await read(JSON.parse(JSON.stringify({
    version: 1, source: `  <b>Atlas</b>\n${"x".repeat(400)}`,
    accounts: [
      null, 7, { network: "myspace", handle: "atlas", days: { [today]: ok } }, { network: "__proto__", handle: "atlas", days: {} }, { network: "x", handle: "not a handle", days: { [today]: ok } }, { network: "x", handle: { a: 1 }, days: { [today]: ok } },
      { network: "x", handle: "@Atlas_HQ", days: { [today]: { followers: "12", views: -1, likes: 1.5, comments: 3, shares: null, saves: 1e300, admin: 5 }, "2026-02-31": ok, [addDays(today, 1)]: ok, yesterday: ok, constructor: ok, [addDays(today, -1)]: [1], [addDays(today, -2)]: { followers: "a" } } },
      { network: "threads", handle: "atlas", days: long }, { network: "telegram", handle: "atlas_news", days: "none" },
    ],
    posts: [
      "x", { network: "x", handle: "atlas_hq", url: "javascript:alert(1)", at: new Date(now - DAY).toISOString(), media: "hologram", text: "<img src=x onerror=alert(1)>", views: 10, likes: "4" },
      { network: "x", handle: "atlas_hq", url: "https://x.com/a/1", at: "soon" }, { network: "x", handle: "atlas_hq", url: "https://x.com/a/2", at: new Date(now + DAY).toISOString() }, { network: "x", handle: "atlas_hq", at: 12 },
      ...Array.from({ length: 5000 }, (_, index) => ({ network: "threads", handle: "atlas", url: `https://threads.net/${index}`, at: new Date(now - 2 * DAY - index * 1000).toISOString(), media: "video" })),
    ],
  })));
  assert.equal(file.error, null);
  assert.deepEqual([file.source.length, file.source.startsWith("<b>Atlas</b> x")], [40, true]);
  assert.deepEqual(file.accounts.map(({ network, handle, days }) => [network, handle, days.size]), [["x", "Atlas_HQ", 1], ["threads", "atlas", 400]]);
  assert.deepEqual(file.accounts[0].days.get(today), { comments: 3 });
  assert.equal(file.posts.length, 2000);
  assert.deepEqual((({ url, format, text, views, likes }) => ({ url, format, text, views, likes }))(file.posts[0]), { url: null, format: "text", text: "<img src=x onerror=alert(1)>", views: 10, likes: undefined });
  for (const data of [[], "text", 4, { version: 1 }, { version: 1, accounts: {} }]) assert.match((await read(data)).error, /does not have the expected form/);
});

test("posts of the file feed the audit: ranking, formats, times and advice", async () => {
  const state = { file: agentsFile() };
  const { add, call } = bench(state);
  await add([...followed, { network: "threads", handle: "atlas" }]);
  await call("POST", "/audit", { body: { project, zone: "UTC" } });
  const data = await call("GET", "/audit", { query: { project } });
  assert.equal(data.error, null);
  assert.deepEqual([data.total, data.posts[0].network, data.formats[0].format], [24, "instagram", "video"]);
  assert.ok(data.slots.length && data.posts.some(({ url }) => url?.startsWith("https://www.instagram.com/")));
  assert.equal(data.advice.items.length, 3);
  assert.deepEqual(data.skipped.map(({ reason }) => reason), ["Your agents' file has no posts for this account. Connect Zernio in Connections, then link Telegram @atlas_news in Accounts to get its posts.", "Connect Zernio or Buffer in Connections, then link Threads @atlas in Accounts to get its posts."]);
});

test("the audit gives advice on posts that have no text and no hashtag", async () => {
  const file = agentsFile();
  for (const post of file.posts) delete post.text;
  const { add, call } = bench({ file });
  await add(followed.slice(0, 1));
  await call("POST", "/audit", { body: { project, zone: "Europe/Paris" } });
  const { advice, adviceError, total } = await call("GET", "/audit", { query: { project } });
  assert.deepEqual([adviceError, advice?.items.length, total], [null, 3, 24]);
  assert.match(advice.items[0].evidence[1].label, /^Instagram (video|image|post) of \d{4}-\d\d-\d\d$/);
});

test("planned posts of the file show at any date within a year, once each however often the file is written again", async () => {
  const at = (days) => new Date(Date.now() + days * DAY).toISOString().replace(/\.\d+Z$/, "Z");
  const launch = { network: "instagram", handle: "atlas.app", title: "Launch day", at: at(36), automation: "launch plan" };
  const file = { ...agentsFile(), planned: [{ network: "instagram", handle: "atlas.app", title: "Teaser", at: at(3) }, launch, { ...launch }, { ...launch, title: "Too far", at: at(400) }] };
  const { add, call } = bench({ file });
  await add(followed);
  const month = (days) => { const day = new Date(Date.now() + days * DAY); return { from: new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1)).toISOString(), to: new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1)).toISOString() }; };
  const shown = async (days) => (await call("GET", "/calendar", { query: { project, ...month(days) } })).posts.filter(({ agents }) => agents);
  const first = await shown(36);
  assert.deepEqual(first.map(({ text, status, automation }) => [text, status, automation]), [["Launch day", "automatic", "launch plan"]], "the same item twice is one post");
  assert.deepEqual((await shown(36)).map(({ id }) => id), first.map(({ id }) => id), "reading the file again gives the same post");
  assert.deepEqual(await shown(400), [], "past a year, nothing");
});

test("a LinkedIn profile with accents is added, kept in one form, and not added twice", async () => {
  const { add, rows } = bench();
  const reply = await add([{ network: "linkedin", handle: "in/léo-mesbah" }]);
  assert.equal(reply.error, undefined, JSON.stringify(reply));
  await add([{ network: "linkedin", handle: "https://www.linkedin.com/in/l%C3%A9o-mesbah/" }]);
  assert.deepEqual((await rows()).map(({ network, handle }) => [network, handle]), [["linkedin", "in/léo-mesbah"]]);
});
