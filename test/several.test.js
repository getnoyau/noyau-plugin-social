// Two accounts of one network, accounts that start late, what already works without a service, and the posts the project's automations will publish.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { readFile } from "../lib/agents.js";
import { addDays, dayOf } from "../lib/stats.js";
import { aiAnswer, publicPage } from "./fake-insights.js";
import { fakeFetch, KEY } from "./fake-zernio.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const HOUR = 3_600_000;
const today = dayOf(Date.now());
const days = (length, read) => Object.fromEntries(Array.from({ length }, (_, back) => [addDays(today, -back), read(back)]));
const inHours = (hours) => new Date(Date.now() + hours * HOUR).toISOString();
const file = (more = {}) => ({
  version: 1, source: "Atlas metrics",
  accounts: [{ network: "telegram", handle: "atlas_news", days: days(40, (back) => ({ followers: 1000 - back })) }, { network: "x", handle: "atlas_hq", days: days(40, () => ({ followers: 300 })) }, { network: "telegram", handle: "atlas_studio", days: days(1, () => ({ followers: 220 })) }],
  ...more,
});

async function bench(data = file(), accounts = [["telegram", "atlas_news"], ["x", "atlas_hq"], ["telegram", "atlas_studio"], ["telegram", "atlas_fr"], ["facebook", "atlas"]]) {
  const state = { requests: [], data };
  const app = testPlugin(plugin, {
    permissions, accountSchedules: ["snapshots", "insights"], fetch: fakeFetch(state), web: (url) => publicPage(url), ai: (input) => JSON.stringify(aiAnswer(input)),
    noyau: { projects: { data: () => ({ data: structuredClone(state.data), updatedAt: new Date().toISOString() }) } },
  });
  const call = async (method, path, options) => (await app.route(method, path, options)).body;
  await call("POST", "/accounts", { body: { project, items: accounts.map(([network, handle]) => ({ network, handle })) } });
  const window = { from: new Date(Date.now() - 20 * 24 * HOUR).toISOString(), to: new Date(Date.now() + 35 * 24 * HOUR).toISOString() };
  return {
    app, state, call,
    board: (query) => call("GET", "/dashboard", { query: { project, ...query } }),
    coverage: () => call("GET", "/coverage", { query: { project } }),
    calendar: () => call("GET", "/calendar", { query: { project, ...window } }),
    sync: () => call("POST", "/calendar/sync", { body: { project, ...window } }),
  };
}

test("overview: accounts first read today do not raise the total, and the page says since when they are measured", async () => {
  const { board } = await bench();
  const data = await board();
  assert.equal(data.total.followers, 1000 + 300 + 220 + 1204);
  assert.deepEqual([data.total.followersDelta.value, data.total.followersDelta.accounts, data.total.followersDelta.of], [7, 2, 4]);
  assert.equal(data.series.at(-1).followers - data.series.at(-8).followers, 7);
  assert.equal(Math.max(...data.series.slice(1).map((point, index) => point.followers - data.series[index].followers)), 1);
  assert.deepEqual(data.starts.map(({ handle, label, date }) => [handle, label, date]), [["atlas_studio", "Telegram", today], ["atlas_fr", "Telegram", today]]);
});

test("overview: each account of a network is named with its figure, and can be shown alone", async () => {
  const { board, call } = await bench();
  const data = await board();
  const card = data.cards.find(({ network }) => network === "telegram");
  assert.deepEqual(card.accounts.map(({ handle, followers }) => [handle, followers]), [["atlas_news", 1000], ["atlas_studio", 220], ["atlas_fr", 1204]]);
  assert.equal(card.source, "From your agents and Public page");
  const { id } = data.choices.find(({ handle }) => handle === "atlas_studio");
  const alone = await board({ network: id });
  assert.deepEqual([alone.network, alone.total.followers, alone.cards.map(({ handles }) => handles)], [id, 220, [["atlas_studio"]]]);
  assert.deepEqual((await board({ network: "telegram" })).cards.map(({ handles }) => handles[0]), ["atlas_news", "atlas_studio", "atlas_fr"]);
  assert.deepEqual((await call("GET", "/accounts", { query: { project } })).accounts.map(({ handle }) => handle), ["atlas_news", "atlas_studio", "atlas_fr", "atlas_hq", "atlas"], "side by side in Accounts");
});

test("audit: one account of a network can be shown alone", async () => {
  const post = (handle, index) => ({ network: "telegram", handle, at: inHours(-72 - index), url: `https://t.me/${handle}/${index}`, text: `Note ${index}`, views: 100, likes: 5 });
  const { call } = await bench(file({ posts: [0, 1, 2].flatMap((index) => [post("atlas_news", index), post("atlas_studio", index)]) }));
  await call("POST", "/audit", { body: { project } });
  const data = await call("GET", "/audit", { query: { project } });
  assert.deepEqual([data.total, data.choices.map(({ handle }) => handle)], [6, ["atlas_news", "atlas_studio"]]);
  const alone = await call("GET", "/audit", { query: { project, network: data.choices[1].id } });
  assert.deepEqual([alone.total, [...new Set(alone.posts.map(({ handle }) => handle))]], [3, ["atlas_studio"]]);
});

test("connections: accounts read by the agents or from their public page, with the date of their last figures", async () => {
  const { coverage } = await bench();
  const data = await coverage();
  assert.deepEqual(data.accounts.map(({ handle, by, date }) => [handle, by, date]), [["atlas_news", "agents", today], ["atlas_studio", "agents", today], ["atlas_fr", "page", today], ["atlas_hq", "agents", today]]);
  assert.deepEqual(data.networks.map(({ id }) => id), ["telegram", "x"], "Facebook has no figures: it waits for a service");
  const missing = await bench(file(), [["telegram", "atlas_news"], ["telegram", "atlas_void"]]);
  assert.deepEqual((await missing.coverage()).networks, [], "one account of the network still waits");
});

test("planned posts of the file: what is wrong is left out, the rest stays", async () => {
  const good = { network: "x", handle: "@Atlas_HQ", at: "2026-03-02T10:00:00+02:00", title: "Weekly   recap", media: "image", automation: "Recaps", url: "https://atlas.example/recap" };
  const now = Date.parse("2026-03-01T00:00:00Z");
  const bad = [null, 3, {}, { ...good, network: "myspace" }, { ...good, title: " " }, { ...good, at: "2026-03-02T10:00:00" }, { ...good, at: "2026-02-28T10:00:00Z" }, { ...good, at: "2027-03-15T10:00:00Z" }, { ...good, at: "soon" }];
  const parse = async (planned) => (await readFile({ noyau: { projects: { data: async () => ({ data: file({ planned }), updatedAt: "2026-03-01T00:00:00Z" }) } } }, project, now)).planned;
  assert.deepEqual(await parse([...bad, { ...good, url: "javascript:alert(1)", media: "hologram", at: "2026-03-02T10:00:00+0200" }, good]), [
    { network: "x", handle: "Atlas_HQ", at: "2026-03-02T08:00:00.000Z", title: "Weekly recap", format: null, automation: "Recaps", url: null },
    { network: "x", handle: "Atlas_HQ", at: "2026-03-02T08:00:00.000Z", title: "Weekly recap", format: "image", automation: "Recaps", url: "https://atlas.example/recap" },
  ]);
  assert.equal((await parse(Array.from({ length: 700 }, () => good))).length, 500);
  assert.deepEqual(await parse("nothing"), []);
});

test("calendar: automatic posts are shown read only, then leave their place to the real ones", async () => {
  const planned = [{ network: "telegram", handle: "atlas_news", at: inHours(2), title: "Evening summary", automation: "Daily summary", url: "https://atlas.example/summary" }, { network: "telegram", handle: "atlas_studio", at: inHours(2), title: "Studio notes" }, { network: "tiktok", handle: "stranger", at: inHours(3), title: "Not followed here" }];
  const { calendar, sync, state, call } = await bench(file({ planned }));
  for (const data of [await calendar(), await sync()]) {
    assert.deepEqual(data.posts.map(({ text, status, external, automation, targets }) => [text, status, external, automation, targets[0].handle]), [["Evening summary", "automatic", true, "Daily summary", "atlas_news"], ["Studio notes", "automatic", true, null, "atlas_studio"]]);
  }
  const [{ id }] = (await calendar()).posts;
  for (const [method, path] of [["POST", `/posts/${id}/move`], ["POST", `/posts/${id}/cancel`], ["DELETE", `/posts/${id}`]]) assert.match((await call(method, path, { body: { project, at: inHours(5) }, query: { project } })).error, /no longer in the calendar/);
  state.data = file({ planned: [{ ...planned[0], at: inHours(-1) }], posts: [{ network: "telegram", handle: "atlas_news", at: inHours(-1), url: "https://t.me/atlas_news/7", text: "Evening summary, as sent" }] });
  assert.deepEqual((await sync()).posts.map(({ text, status, targets }) => [text, status, targets[0].url]), [["Evening summary, as sent", "published", "https://t.me/atlas_news/7"]]);
  state.data = { version: 2 };
  assert.match((await sync()).error, /does not have the expected form/);
});

test("calendar: a post known by a service and by the agents is shown once", async () => {
  const { call, sync, state } = await bench(file());
  await call("PUT", "/connections/zernio", { body: { key: KEY } });
  const at = new Date(Math.ceil(Date.now() / HOUR) * HOUR + 24 * HOUR).toISOString();
  const { accounts } = await call("GET", "/accounts", { query: { project } });
  const { post } = await call("POST", "/posts", { body: { project, text: "From Social", at, accounts: [accounts.find(({ network }) => network === "x").id] } });
  const reply = await call("POST", `/posts/${post.id}/schedule`, { body: { project } });
  assert.equal(reply.post?.status, "scheduled", JSON.stringify(reply));
  state.data = file({ planned: [{ network: "x", handle: "atlas_hq", at, title: "From Social" }, { network: "telegram", handle: "atlas_news", at, title: "Elsewhere" }] });
  assert.deepEqual((await sync()).posts.map(({ text, status }) => [text, status]).sort(), [["Elsewhere", "automatic"], ["From Social", "scheduled"]]);
});
