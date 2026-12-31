import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { atHandle, NETWORKS, parseProfile, readHandle } from "../lib/networks.js";
import { PROVIDERS } from "../lib/providers/index.js";
import { addDays, dayOf } from "../lib/stats.js";
import { runSnapshots } from "../lib/sync.js";
import { instructionsFor } from "../ui-src/instructions.js";
import { fakeFetch, KEY } from "./fake-zernio.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const today = dayOf(Date.now());
const yesterday = addDays(today, -1);

function bench({ file = null, state = {} } = {}) {
  state.requests ||= [];
  const pages = [];
  const app = testPlugin({ ...plugin, routes: { ...plugin.routes, "POST /later": ({ body }, ctx) => runSnapshots(ctx, body).then(() => ({ ok: true })) } }, {
    permissions, accountSchedules: ["snapshots", "posts"], fetch: fakeFetch(state),
    web: async (url) => { pages.push(String(url)); return { status: 200, text: '<meta name="description" content="900 followers">' }; },
    noyau: { projects: { links: () => ({ links: [], truncated: false }), data: () => ({ data: state.file || file, updatedAt: new Date().toISOString() }) } },
  });
  const call = async (method, path, options) => { const { status, body } = await app.route(method, path, options); return status === 200 ? body : { status, ...body }; };
  const add = async (handle = "u/atlas_dev") => (await call("POST", "/accounts", { body: { project, items: [{ network: "reddit", handle }] } })).accounts.find(({ network }) => network === "reddit");
  const row = async () => (await call("GET", "/accounts", { query: { project } })).accounts.find(({ network }) => network === "reddit");
  const enter = (id, values) => call("PUT", `/accounts/${id}/figures`, { body: { project, date: today, ...values } });
  const card = async () => (await call("GET", "/dashboard", { query: { project } })).cards.find(({ network }) => network === "reddit");
  return { app, call, add, row, enter, card, pages, state };
}

test("a profile typed, pasted or found is one account; a community or a post is not one", () => {
  for (const text of ["atlas_dev", "@atlas_dev", "u/atlas_dev", "/u/atlas_dev", "https://www.reddit.com/user/atlas_dev/", "https://old.reddit.com/u/atlas_dev"]) assert.equal(readHandle("reddit", text), "u/atlas_dev", text);
  for (const text of ["", "a b", "u/", "r/selfhosted", "https://www.reddit.com/r/selfhosted", "https://x.com/atlas"]) assert.equal(readHandle("reddit", text), null, text);
  for (const url of ["https://www.reddit.com/r/selfhosted", "https://www.reddit.com/r/a/comments/1/b", "https://www.reddit.com/user/atlas/comments"]) assert.equal(parseProfile(url), null, url);
  assert.deepEqual([atHandle("u/atlas_dev"), NETWORKS.reddit.url("u/atlas_dev")], ["u/atlas_dev", "https://www.reddit.com/user/atlas_dev/"]);
});

test("Reddit is never read: no page, no service, and a plain reason", async () => {
  assert.deepEqual(PROVIDERS.filter(({ networks }) => networks.includes("reddit")), []);
  const { call, add, row, pages, state, app } = bench();
  await call("PUT", "/connections/zernio", { body: { key: KEY } });
  await add();
  await app.route("POST", "/later", { body: { now: Date.now() + 86_400_000 } });
  await call("POST", "/refresh");
  const { status, byHand, links } = await row();
  assert.deepEqual([status, byHand, links], [{ ok: false, code: "by-hand", note: "Reddit does not allow automatic reading" }, "Reddit does not allow automatic reading", {}]);
  assert.deepEqual(pages, []);
  assert.ok(!JSON.stringify(state.requests).includes("reddit"));
});

test("figures entered by hand: shown, corrected, deleted, and kept by the next runs", async () => {
  const { app, add, row, enter, card } = bench();
  const { id } = await add();
  await enter(id, { date: yesterday, followers: "120" });
  await enter(id, { followers: "128", views: "900", likes: 14, comments: "" });
  let shown = await card();
  assert.deepEqual([shown.followers, shown.source], [128, "Entered by hand"]);
  let account = await row();
  assert.deepEqual([account.status, account.entered], [{ ok: true, source: "manual" }, { [yesterday]: { followers: 120 }, [today]: { followers: 128, views: 900, likes: 14 } }]);
  await enter(id, { followers: "130" });
  await app.route("POST", "/later", { body: { now: Date.now() } });
  account = await row();
  assert.deepEqual(account.entered[today], { followers: 130 }, "a day is replaced whole, and a run leaves it alone");
  await enter(id, {});
  await enter(id, { date: yesterday });
  account = await row();
  assert.deepEqual([account.entered, account.status.code], [{}, "by-hand"]);
  shown = await card();
  assert.equal(shown.followers, null, "unknown, never 0");
});

test("a wrong figure, a wrong day and another network are refused, and nothing is kept", async () => {
  const { call, add, row, enter } = bench();
  const { id } = await add();
  for (const [values, words] of [
    [{ followers: "1 200" }, /whole numbers/], [{ followers: "-3" }, /whole numbers/], [{ views: "1.5" }, /whole numbers/], [{ likes: "12k" }, /whole numbers/], [{ comments: 1e12 }, /whole numbers/], [{ followers: {} }, /whole numbers/],
    [{ followers: 1, date: addDays(today, 1) }, /today at the latest/], [{ followers: 1, date: addDays(today, -31) }, /last 30 days/], [{ followers: 1, date: "2026-02-31" }, /Choose a day/], [{ followers: 1, date: "__proto__" }, /Choose a day/],
  ]) { const reply = await enter(id, values); assert.equal(reply.status, 400, JSON.stringify(values)); assert.match(reply.error, words); }
  assert.deepEqual((await row()).entered, {});
  assert.equal((await enter("nobody", { followers: 1 })).status, 404);
  const { accounts } = await call("POST", "/accounts", { body: { project, items: [{ network: "telegram", handle: "atlas_news" }] } });
  const other = accounts.find(({ network }) => network === "telegram");
  assert.equal(other.byHand, undefined);
  assert.match((await enter(other.id, { followers: 1 })).error, /reads the figures of Telegram itself/);
});

test("the file of the agents fills it too; for the same figure of a day, the person comes first", async () => {
  const { add, row, enter, card } = bench({ file: { version: 1, source: "Atlas collector", accounts: [{ network: "reddit", handle: "atlas_dev", days: { [today]: { followers: 200, views: 50 } } }] } });
  const { id } = await add();
  assert.deepEqual([(await row()).status.source, (await card()).followers], ["agents", 200]);
  await enter(id, { followers: 205 });
  const shown = await card();
  assert.equal(shown.followers, 205);
  assert.match(instructionsFor([{ network: "reddit", handle: "u/atlas_dev" }], today), /Reddit does not allow automatic reading: only write the figures that a person/);
  assert.doesNotMatch(instructionsFor([{ network: "x", handle: "atlas" }], today), /Reddit/);
});

test("a post for Reddit stays a draft and says why", async () => {
  const { call, add } = bench();
  await call("PUT", "/connections/zernio", { body: { key: KEY } });
  const { id } = await add();
  const { post } = await call("POST", "/posts", { body: { project, text: "Hello", accounts: [id], media: [], at: new Date(Date.now() + 7_200_000).toISOString() } });
  const reply = await call("POST", `/posts/${post.id}/schedule`, { body: { project } });
  assert.match(reply.error, /cannot publish on Reddit: this post stays a draft\. Take off u\/atlas_dev/);
  assert.equal((await call("GET", `/posts/${post.id}`, { query: { project } })).post.status, "draft");
});
