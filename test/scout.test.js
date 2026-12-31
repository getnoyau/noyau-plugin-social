import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { checkLinks, RECENT_DAYS } from "../lib/scout.js";
import { publicPage, scoutAnswer } from "./fake-insights.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const DAY = 86_400_000;
const GUIDE = "# Atlas brand\n\nAtlas helps small product teams plan their week. Site: https://atlas.example/.\n\n## Tone of voice\nCalm and direct.";

// The engines of a Noyau that offers the choice, added here until the plugin SDK simulates them. `state.answers` names another AI than the one asked.
function withEngines(definition, state) {
  const give = (ctx) => ({ ...ctx, ai: { ...ctx.ai, engines: async () => state.engines, complete: async ({ engine, ...options }) => { state.engineAsked.push(engine); return { ...await ctx.ai.complete(options), ...(engine ? { engine: state.answers || engine } : {}) }; } } });
  const wrap = (handlers) => Object.fromEntries(Object.entries(handlers).map(([name, handler]) => [name, (...args) => handler(...args.slice(0, -1), give(args.at(-1)))]));
  return { ...definition, routes: wrap(definition.routes), schedules: wrap(definition.schedules) };
}

// `state.ai` replaces the answers of the AI, `state.web` the public pages.
async function bench(more = {}) {
  const state = { asked: [], read: [], engineAsked: [], ...more };
  const app = testPlugin(state.engines ? withEngines(plugin, state) : plugin, {
    permissions, accountSchedules: ["snapshots", "insights"],
    web: (url) => { state.read.push(url); if (url === "https://atlas.example/") return { status: 200, contentType: "text/html", text: "<h1>Atlas</h1><p>Plan the week of your product team.</p>" }; return (state.web || publicPage)(url); },
    ai: (input) => { state.asked.push(input); return JSON.stringify((state.ai || scoutAnswer)(input)); },
    noyau: { projects: { list: () => ({ projects: [{ id: project, name: "Atlas" }] }), brand: () => ({ colors: [], fonts: [], logos: [], documents: [{ file: "docs/brand.md", title: "Atlas brand", text: GUIDE }], truncated: false }) } },
  });
  const call = async (method, path, options) => { const { status, body } = await app.route(method, path, options); return status === 200 ? body : { status, ...body }; };
  const add = (items) => call("POST", "/accounts", { body: { project, items } });
  const view = async () => call("GET", "/scout", { query: { project } });
  const run = async () => { const asked = await call("POST", "/scout/run", { body: { project } }); await app.schedule("insights", { as: "test" }); return asked; };
  return { app, state, call, add, view, run };
}

test("scout: nothing to look for before the project has accounts", async () => {
  const { call, view } = await bench();
  assert.deepEqual((await view()).channels, []);
  const refused = await call("POST", "/scout/run", { body: { project } });
  assert.equal(refused.status, 400);
  assert.match(refused.error || refused.message, /accounts first/);
});

test("scout: the niche comes from the project itself, then each network gets checked findings", async () => {
  const { add, view, run, state } = await bench();
  await add([{ network: "instagram", handle: "atlas.app" }, { network: "x", handle: "atlas_hq" }, { network: "youtube", handle: "@atlasapp" }]);
  await run();
  const data = await view();
  assert.equal(data.running, false);
  assert.equal(data.niche.text, "Planning tools for small product teams, with short tips and behind-the-scenes posts.");
  assert.deepEqual(data.niche.from, ["docs/brand.md", "atlas.example", "3 accounts"]);
  assert.equal(data.niche.edited, false);
  // The niche is asked without the web; each network with it, and with what the project said about itself.
  const niche = state.asked.find(({ system }) => system.includes("say what a project is about"));
  assert.equal(niche.web, undefined);
  assert.match(niche.prompt, /Plan the week of your product team/);
  assert.match(niche.prompt, /Calm and direct/);
  const channels = state.asked.filter(({ system }) => system.includes("research what works right now"));
  assert.equal(channels.length, 3);
  assert.ok(channels.every(({ web, json }) => web === true && json === true));
  assert.ok(channels.some(({ prompt }) => prompt.includes("YouTube (Shorts first")));
  assert.ok(channels.every(({ prompt }) => prompt.includes("Planning tools for small product teams")));

  assert.deepEqual(data.channels.map(({ network, state: status }) => [network, status]), [["instagram", "done"], ["x", "closed"], ["youtube", "done"]]);
  const instagram = data.channels[0];
  assert.deepEqual(instagram.general.map(({ title }) => title), ["Stickman animations on Instagram", "The 'expectation vs reality' meme"], "a finding without a source read here, or only with old ones, is left out");
  const [stickman] = instagram.general;
  assert.deepEqual(stickman.links.map(({ url, checked }) => [url, checked]), [["https://trends.example/instagram-stickman", true], ["https://www.instagram.com/reel/stickInstagram/", false]]);
  assert.match(stickman.seen, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(stickman.why && stickman.idea && stickman.format);
  assert.equal(instagram.niche[0].links.length, 2);
  assert.match(data.channels[1].note, /without signing in/);
  assert.ok(data.runAt > 0);
  assert.equal(data.nextAt, data.runAt + 7 * DAY);
  assert.ok(!state.read.some((url) => url.includes("old-format")), "a source too old is not even read");
});

test("scout: an idea becomes a draft in the calendar, never a published post", async () => {
  const { add, view, run, call } = await bench();
  await add([{ network: "instagram", handle: "atlas.app" }]);
  await run();
  const [idea] = (await view()).channels[0].general;
  const at = new Date(Date.now() + 2 * DAY).toISOString();
  const reply = await call("POST", "/scout/draft", { body: { project, id: idea.id, at, timezone: "Europe/Paris" } });
  assert.equal(reply.post.status, "draft");
  assert.equal(reply.post.targets[0].network, "instagram");
  assert.match(reply.post.text, /^Animate a stickman/);
  assert.equal(reply.channels[0].general[0].added, reply.post.id);
  const calendar = await call("GET", "/calendar", { query: { project, from: new Date(Date.now()).toISOString(), to: new Date(Date.now() + 5 * DAY).toISOString() } });
  assert.ok(JSON.stringify(calendar).includes(reply.post.id));
  assert.equal((await call("POST", "/scout/draft", { body: { project, id: "f-gone" } })).status, 404);
});

test("scout: the person's niche wins until cleared, and the weekly run can be switched off", async (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-01T10:00:00Z") });
  const { add, view, run, call, app, state } = await bench();
  await add([{ network: "instagram", handle: "atlas.app" }]);
  await run();
  const edited = (await call("PUT", "/scout/niche", { body: { project, text: "Calm planning for indie game studios" } }));
  assert.deepEqual([edited.niche.text, edited.niche.edited], ["Calm planning for indie game studios", true]);
  assert.equal((await call("PUT", "/scout/niche", { body: { project, text: "x".repeat(241) } })).status, 400);
  const before = state.asked.length;
  context.mock.timers.tick(8 * DAY);
  await app.schedule("insights", { as: "test" });
  const weekly = state.asked.slice(before);
  assert.equal(weekly.length, 1, "a week later only the channels are read: the edited niche is not asked again");
  assert.match(weekly[0].prompt, /indie game studios/);
  assert.equal((await call("PUT", "/scout/auto", { body: { project, on: false } })).auto, false);
  context.mock.timers.tick(8 * DAY);
  await app.schedule("insights", { as: "test" });
  assert.equal(state.asked.length, before + 1, "switched off: no run");
  assert.equal((await view()).nextAt, null);
  const cleared = (await call("PUT", "/scout/niche", { body: { project, text: "" } }));
  assert.equal(cleared.niche.edited, false);
});

test("scout: a network that fails keeps what an earlier run found, with its date", async () => {
  const { add, view, run, state } = await bench();
  await add([{ network: "instagram", handle: "atlas.app" }]);
  await run();
  const first = (await view()).channels[0];
  state.ai = (input) => { if (input.web) throw Object.assign(new Error("AI is currently unreachable."), { statusCode: 502, code: "ai-failed" }); return scoutAnswer(input); };
  await run();
  const again = (await view()).channels[0];
  assert.equal(again.state, "failed");
  assert.equal(again.error, "AI is currently unreachable.");
  assert.deepEqual(again.general.map(({ id }) => id), first.general.map(({ id }) => id));
  assert.equal(again.at, first.at);
});

test("scout: asked again within the millisecond the last run ended, it still runs", async (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-21T12:00:00Z") });
  const { add, view, run, state } = await bench();
  await add([{ network: "instagram", handle: "atlas.app" }]);
  await run();
  const before = state.asked.length;
  await run();
  assert.ok(state.asked.length > before);
  assert.equal((await view()).channels[0].state, "done");
});

test("checkLinks: read here, recent, at most three; a network post only next to a source that was read", async () => {
  const now = Date.parse("2026-12-21T12:00:00Z");
  const ctx = { web: { read: async (url) => publicPage(url, now) } };
  const day = (days) => new Date(now - days * DAY).toISOString().slice(0, 10);
  assert.deepEqual(await checkLinks(ctx, [{ url: "https://www.instagram.com/reel/a/", date: day(1) }], now), [], "an unread network post alone proves nothing");
  assert.deepEqual(await checkLinks(ctx, [{ url: "https://trends.example/a" }], now), [], "a source needs a date");
  assert.deepEqual(await checkLinks(ctx, [{ url: "https://trends.example/a", date: day(RECENT_DAYS + 1) }], now), []);
  assert.deepEqual(await checkLinks(ctx, [{ url: "http://trends.example/a", date: day(1) }, { url: "javascript:alert(1)", date: day(1) }], now), []);
  const kept = await checkLinks(ctx, ["a", "a", "b", "c", "d"].map((slug) => ({ url: `https://trends.example/${slug}`, date: day(2), title: "T".repeat(500) })), now);
  assert.deepEqual(kept.map(({ url }) => url), ["https://trends.example/a", "https://trends.example/b", "https://trends.example/c"]);
  assert.ok(kept.every(({ title, checked }) => title.length <= 140 && checked));
});

const CODEX = { id: "codex", label: "Codex" };
const CLAUDE = { id: "claude", label: "Claude" };
const setEngine = (call, engine, where = project) => call("PUT", "/scout/engine", { body: { project: where, engine } });

test("scout engine: Codex by default, the choice is saved per project and used by the button and the weekly run", async (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-01T10:00:00Z") });
  const { add, view, run, call, app, state } = await bench({ engines: [CLAUDE, CODEX] });
  await add([{ network: "instagram", handle: "atlas.app" }]);
  assert.deepEqual([(await view()).engine, (await view()).engines], ["codex", [CODEX, CLAUDE]]);
  await run();
  assert.deepEqual(state.engineAsked, [undefined, "codex"], "the niche is found without the web, as before");
  assert.deepEqual([(await view()).channels[0].by, (await view()).channels[0].insteadOf], ["Codex", null]);

  assert.equal((await setEngine(call, "claude")).engine, "claude");
  assert.equal((await call("GET", "/scout", { query: { project: "project-other-0a1b2c" } })).engine, "codex", "another project keeps its own");
  state.engineAsked.length = 0;
  context.mock.timers.tick(1000);
  await run();
  assert.equal(state.engineAsked.at(-1), "claude");
  assert.equal((await view()).channels[0].by, "Claude");
  state.engineAsked.length = 0;
  context.mock.timers.tick(8 * DAY);
  await app.schedule("insights", { as: "test" });
  assert.equal(state.engineAsked.at(-1), "claude", "the weekly run");
});

test("scout engine: when the chosen AI has no quota, the card says which one searched", async () => {
  const { add, view, run, state } = await bench({ engines: [CODEX, CLAUDE], answers: "claude" });
  await add([{ network: "instagram", handle: "atlas.app" }, { network: "x", handle: "atlas_hq" }]);
  await run();
  assert.deepEqual((await view()).channels.map(({ by, insteadOf }) => [by, insteadOf]), [["Claude", "Codex"], ["Claude", "Codex"]], "a closed network too");
  assert.equal((await view()).engine, "codex", "the choice stays");
  state.ai = (input) => { if (input.web) throw Object.assign(new Error("AI is currently unreachable."), { statusCode: 502, code: "ai-failed" }); return scoutAnswer(input); };
  state.answers = null;
  await run();
  const failed = (await view()).channels[0];
  assert.deepEqual([failed.state, failed.by], ["failed", "Claude"], "what stays on the card keeps the AI that found it");
});

test("scout engine: unknown or disconnected AIs are refused, and a choice waits while its AI is away", async () => {
  const { add, view, run, call, state } = await bench({ engines: [CODEX, CLAUDE, { id: "antigravity", label: "Antigravity" }] });
  await add([{ network: "instagram", handle: "atlas.app" }]);
  for (const engine of ["antigravity", "gpt", "", undefined, null, ["codex"], "constructor"]) assert.equal((await setEngine(call, engine)).status, 400, JSON.stringify(engine));
  await setEngine(call, "claude");
  state.engines = [CODEX];
  assert.equal((await setEngine(call, "claude")).status, 400);
  assert.deepEqual([(await view()).engine, (await view()).engines], ["codex", [CODEX]]);
  state.engines = [CODEX, CLAUDE];
  assert.equal((await view()).engine, "claude");
  state.engines = [];
  await run();
  assert.equal(state.engineAsked.at(-1), undefined, "nothing offered: Noyau chooses, as before");
});

test("scout engine: a Noyau without the choice works as before", async () => {
  const { add, view, run, call, state } = await bench();
  await add([{ network: "instagram", handle: "atlas.app" }]);
  await run();
  const data = await view();
  assert.deepEqual([data.engine, data.engines, data.channels[0].by, data.channels[0].state], [null, [], null, "done"]);
  assert.ok(state.asked.every((input) => !("engine" in input)));
  assert.equal((await setEngine(call, "codex")).status, 400);
});
