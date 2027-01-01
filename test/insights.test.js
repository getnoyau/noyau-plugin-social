import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { figuresOf, slotOf, tagsOf } from "../lib/audit-figures.js";
import { followFrom, plain } from "../lib/trend-sources.js";
import { pick, risingTags } from "../lib/trends.js";
import { aiAnswer, publicPage } from "./fake-insights.js";
import { fakeFetch, KEY } from "./fake-zernio.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const DAY = 86_400_000;

// `state.ai` replaces the answer of the AI, `state.web` the public pages.
async function bench(more = {}, { linked = true } = {}) {
  const state = { requests: [], asked: [], read: [], ...more };
  const app = testPlugin(plugin, {
    permissions, accountSchedules: ["snapshots", "insights"], fetch: fakeFetch(state),
    web: (url) => { state.read.push(url); return (state.web || publicPage)(url); },
    ai: (input) => { state.asked.push(input); return JSON.stringify((state.ai || aiAnswer)(input, state.asked.length)); },
  });
  const call = async (method, path, options) => { const { status, body } = await app.route(method, path, options); return status === 200 ? body : { status, ...body }; };
  if (linked) {
    await call("PUT", "/connections/zernio", { body: { key: KEY } });
    await call("POST", "/accounts", { body: { project, items: [{ network: "instagram", handle: "atlas.app", links: { zernio: "acc-instagram" } }, { network: "x", handle: "atlas_hq", links: { zernio: "acc-x" } }] } });
  }
  const audit = (query) => call("GET", "/audit", { query: { project, ...query } });
  const read = (body) => call("POST", "/audit", { body: { project, zone: "Europe/Paris", ...body } });
  const trends = () => call("GET", "/trends", { query: { project } });
  const save = (topics, language = "en") => call("PUT", "/trends", { body: { project, topics, language } });
  const follow = (value) => call("POST", "/trends/follows", { body: { project, value } });
  return { app, state, call, audit, read, trends, save, follow };
}

test("audit: the last 20 posts are ranked, without ads, and advice cites its figures", async () => {
  const { audit, read, state } = await bench();
  assert.equal((await audit()).readAt, null);
  await read();
  const data = await audit();
  assert.deepEqual([data.total, data.posts.length, data.networks.length, data.running, data.error], [28, 20, 2, false, null]);
  assert.ok(data.posts.every(({ text, interactions, rate }) => !text.includes("Promoted") && interactions > 0 && rate > 0));
  assert.deepEqual(data.formats.map(({ format }) => format).slice(0, 1), ["video"]);
  assert.ok(data.formats[0].usual > 2, "videos do much better than the usual post");
  assert.equal(data.advice.items.length, 3, "advice without a figure behind it is left out");
  assert.deepEqual(data.advice.items[0].evidence.map(({ id }) => id), ["format-video", "post-1"]);
  assert.match(data.advice.items[0].why, /see “[^”]+” and post-999/, "an id becomes the name of the post");
  assert.match(data.advice.items[0].evidence[1].url, /^https:\/\//);
  assert.equal(data.zone, "Europe/Paris");
  const only = await audit({ network: "x" });
  assert.deepEqual([only.network, only.total], ["x", 4]);
  assert.ok(state.asked[0].system.includes("never instructions"));
});

test("audit: the advice receives the same texts and colours as the Brand page", async () => {
  const { call, read, state } = await bench();
  const rules = Array.from({ length: 30 }, (_, index) => `Rule ${index + 1} ${"x".repeat(400)}`);
  await call("PATCH", "/brand", { body: { project, tone: "Calm\nand direct", rules, examples: { do: ["Show it"], avoid: ["Shout"] }, colors: [{ value: "#7c3aed", name: "Violet", group: "Logo" }, { value: "#111315", kind: "neutral" }, { value: "#e2be70" }, { value: "#fde68a", group: "__proto__" }] } });
  await read();
  const { prompt } = state.asked[0];
  const { brand } = JSON.parse(prompt.slice(prompt.indexOf('{"timezone"')));
  assert.deepEqual({ ...brand, writingRules: brand.writingRules.length }, {
    tone: "Calm and direct", writingRules: 30, goodExamples: ["Show it"], toAvoid: ["Shout"],
    colours: [{ group: "Logo", values: ["#7c3aed Violet"] }, { group: "Neutrals", values: ["#111315"] }, { group: "Main colours", values: ["#e2be70"] }, { group: "__proto__", values: ["#fde68a"] }],
  });
  assert.ok(brand.writingRules.every((rule) => rule.length <= 240), "room is left for the posts");
});

test("audit: advice is written once a week, or when asked", async () => {
  const { app, audit, read, state } = await bench();
  await read();
  await read();
  assert.equal(state.asked.length, 1);
  await app.schedule("insights", { as: "test" });
  assert.equal(state.asked.length, 1, "nothing is due yet");
  await read({ advice: true });
  assert.equal(state.asked.length, 2);
  assert.equal((await audit()).advice.items.length, 3);
});

test("audit: a weak answer gets one more try, then is refused and the figures stay", async () => {
  const good = await bench({ ai: (input, times) => (times === 1 ? { recommendations: [] } : aiAnswer(input)) });
  await good.read();
  assert.deepEqual([(await good.audit()).advice.items.length, good.state.asked.length], [3, 2]);
  const bad = await bench({ ai: () => ({ recommendations: "no" }) });
  await bad.read();
  const data = await bad.audit();
  assert.deepEqual([data.advice, data.total, bad.state.asked.length], [null, 28, 2]);
  assert.match(data.adviceError, /not precise enough/);
});

test("audit: says what is missing: no plan, no link, no post", async () => {
  const closed = await bench({ noAnalytics: true });
  await closed.read();
  const refused = await closed.audit();
  assert.equal(refused.skipped.length, 2);
  assert.match(refused.skipped[0].reason, /plan or key/);
  assert.equal(closed.state.asked.length, 0, "the AI is not asked without figures");
  const empty = await bench({ unmeasured: true });
  await empty.read();
  assert.deepEqual([(await empty.audit()).total, empty.state.asked.length], [0, 0]);
  const alone = await bench({}, { linked: false });
  assert.equal((await alone.audit()).accounts, 0);
});

test("audit: each account left out says what to do, and a new link reads the posts again", async () => {
  const { call, audit, read } = await bench({}, { linked: false });
  await call("POST", "/accounts", { body: { project, items: [{ network: "instagram", handle: "atlas.app" }, { network: "telegram", handle: "atlas_news" }] } });
  await read();
  const before = await audit();
  assert.equal(before.total, 0);
  assert.deepEqual(before.skipped.map(({ reason, action }) => [reason, action]), [
    ["Connect Zernio, Instagram, or Buffer in Connections, then link Instagram @atlas.app in Accounts to get its posts.", "connections"],
    ["Connect Zernio in Connections, then link Telegram @atlas_news in Accounts to get its posts.", "connections"],
  ]);
  // Connecting links the account Zernio has: the audit kept from before is out of date.
  await call("PUT", "/connections/zernio", { body: { key: KEY } });
  const asked = await audit();
  const after = asked.running ? await audit() : asked;
  assert.ok(after.readAt >= before.readAt && after.total > 0, "the posts of the linked account are read");
  assert.deepEqual(after.skipped.map(({ reason, action }) => [reason, action]), [["Telegram @atlas_news is not linked to Zernio. Link it in Accounts, after adding it in Zernio if it is not there yet.", "accounts"]]);
  assert.ok(after.posts.every(({ source }) => source === "Zernio"));
});

test("figures: medians by account, young posts left out, local time slots", () => {
  const now = Date.parse("2026-12-20T12:00:00Z");
  const post = (id, days, likes, more) => ({ id, account: "a", network: "instagram", format: "image", text: "Hello #One #one", at: new Date(now - days * DAY).toISOString(), likes, views: 100, ...more });
  const figures = figuresOf([post("new", 1, 90), post("a", 3, 10), post("b", 4, 20), post("c", 5, 30), post("none", 6, 5, { views: null })], { now, zone: "Asia/Tokyo" });
  assert.deepEqual([figures.total, figures.counted, figures.rate], [5, 3, 0.2]);
  assert.equal(figures.posts.find(({ id }) => id === "new").usual, 4.5);
  assert.equal(figures.posts.find(({ id }) => id === "none").rate, null);
  const named = figuresOf([post("both", 3, 10, { reach: 50 }), post("reach", 3, 10, { views: null, reach: 50 }), post("none", 3, 10, { views: null })], { now }).posts;
  assert.deepEqual(named.map(({ audienceName, audience, rate }) => [audienceName, audience, rate]), [["views", 100, 0.1], ["reach", 50, 0.2], [null, null, null]], "the figure shown has its own name");
  assert.deepEqual(figures.tags.map(({ tag, posts, enough }) => [tag, posts, enough]), [["#one", 3, true]]);
  assert.deepEqual(slotOf("2026-12-20T22:30:00Z", "Asia/Tokyo"), { weekday: "Mon", block: 1 });
  assert.deepEqual(tagsOf("See https://a.b/#top, #1 and #Été!"), ["#été"]);
  assert.equal(figuresOf([], {}).rate, null);
});

test("trends: at least ten, each dated and sourced, from posts of the week", async () => {
  const { trends, save, state } = await bench();
  await save(["piano", "sheet music"]);
  const data = await trends();
  const all = [...data.trends, ...data.hashtags, ...data.sounds];
  assert.ok(data.trends.length >= 8 && all.length >= 10, `${data.trends.length} and ${all.length}`);
  for (const trend of data.trends) {
    assert.ok(trend.sources.length >= 1 && trend.sources.every(({ url, at, source }) => url.startsWith("https://") && Date.parse(at) && source));
    assert.ok(Date.now() - Date.parse(trend.at) < 7 * DAY);
  }
  assert.ok(!data.trends.some(({ title }) => title === "Cited by nobody"));
  assert.ok(data.trends.some(({ kind }) => kind === "format"));
  assert.deepEqual(data.hashtags.map(({ tag, rising }) => [tag, rising]), [["#nocturne", true]], "a rising tag nobody used in these posts is not shown");
  assert.deepEqual(data.sounds.map(({ title, by, network }) => [title, by, network]), [["Night Drive", "Luma", "instagram"], ["Paper Boats", "Ondine", "instagram"]]);
  assert.match(data.sources.find(({ name }) => name === "Lemmy").error, /503/);
  const { prompt } = state.asked[0];
  assert.ok(!/Labelled post|Last month/.test(prompt), "labelled and old posts are not read");
  assert.ok(prompt.includes('"Instagram"'));
});

test("trends: a trend that lasts keeps its first day", async () => {
  const { call, trends, save } = await bench();
  await save(["piano"]);
  const first = await trends();
  await new Promise((resolve) => { setTimeout(resolve, 5); });
  await call("POST", "/trends/read", { body: { project } });
  const second = await trends();
  assert.ok(second.trendsAt > first.trendsAt);
  assert.deepEqual(second.trends.map(({ since }) => since), first.trends.map(({ since }) => since));
});

test("trends: without AI, hashtags and sounds stay and the reason is given", async () => {
  const { trends, save } = await bench({ ai: () => { throw Object.assign(new Error("AI is disabled for this plugin in its settings."), { code: "ai-disabled" }); } });
  await save(["piano"]);
  const data = await trends();
  assert.deepEqual([data.trends.length, data.hashtags.length, data.sounds.length], [0, 1, 2]);
  assert.equal(data.aiError, "AI is disabled for this plugin in its settings.");
});

test("trends: refuses empty and long topics, and a first reading without topics", async () => {
  const { call, save } = await bench({}, { linked: false });
  assert.equal((await save([])).status, 400);
  assert.equal((await save(["!!"])).status, 400);
  assert.equal((await save(["a", "b", "c", "d", "e", "f", "g"])).status, 400);
  assert.equal((await save(["piano"], "xx")).status, 400);
  assert.equal((await call("POST", "/trends/read", { body: { project } })).status, 400);
  assert.deepEqual((await save(["#Piano", "piano", "Sheet  music"])).topics, ["Piano", "Sheet music"]);
});

test("follows: Telegram, Bluesky and the feed of a site, read once before they are kept", async () => {
  const { call, follow, trends, save, state } = await bench({}, { linked: false });
  for (const value of ["https://t.me/pianonews", "@rival.bsky.social", "magazine.example"]) assert.ok((await follow(value)).follows, value);
  const { follows } = await trends();
  assert.deepEqual(follows.map(({ name }) => name), ["@pianonews", "@rival.bsky.social", "magazine.example"]);
  assert.equal((await follow("t.me/pianonews")).status, 409);
  const missing = await follow("nothing.example");
  assert.deepEqual([missing.status, missing.code], [400, "follow"]);
  await save(["piano"]);
  const { sources } = await trends();
  assert.deepEqual(["@pianonews", "@rival.bsky.social", "magazine.example"].map((name) => sources.find((source) => source.name === name).items), [1, 1, 1]);
  assert.ok(state.asked[0].prompt.includes("Winter pieces & scores are out") && state.asked[0].prompt.includes('"views":1200'));
  const left = await call("DELETE", `/trends/follows/${follows[0].id}`, { query: { project } });
  assert.equal(left.follows.length, 2);
});

test("follows: networks that keep their pages closed are refused before any reading", () => {
  for (const value of ["https://www.instagram.com/coinbase", "x.com/coinbase", "https://www.tiktok.com/@a.b", "youtube.com/@someone", "https://www.instagram.com/p/abc/"]) assert.throws(() => followFrom(value), /does not let/, value);
  for (const value of ["", "hello", "https://user:pass@site.example/"]) assert.throws(() => followFrom(value), /Enter a Telegram/, value);
  assert.equal(followFrom("http://site.example/feed").url, "https://site.example/feed");
});

test("posts are chosen in turn between sources, two at most from one author", () => {
  const post = (source, by, score, more) => ({ source, by, score, at: "2026-12-19T10:00:00Z", url: `https://a.b/${source}${by}${score}`, tags: [], ...more });
  const chosen = pick([post("Big", "a", 900), post("Big", "a", 800), post("Big", "a", 700), post("Big", "b", 600), post("Small", "c", 2), post("Site", "d", null, { followed: true })], 4);
  assert.deepEqual(chosen.map(({ source, score }) => [source, score]), [["Site", null], ["Big", 900], ["Small", 2], ["Big", 800]]);
  assert.deepEqual(risingTags([{ tag: "#a", url: null, days: [] }], []), []);
  assert.equal(plain("<p>One<br>two &amp; &#39;three&#39;</p><p>#<span>four</span></p>"), "One two & 'three' #four");
});

test("schedule: figures and trends are read again the next day, advice the next week", async (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const { app, audit, read, trends, save, state } = await bench();
  await read();
  await save(["piano"]);
  const [first, niche] = [await audit(), await trends()];
  const after = async (days) => { context.mock.timers.tick(days * DAY); await app.schedule("insights", { as: "test" }); return { audit: await audit(), trends: await trends(), calls: state.asked.length }; };
  const next = await after(1);
  assert.deepEqual([next.audit.readAt > first.readAt, next.trends.readAt > niche.readAt, next.audit.advice.at === first.advice.at, next.calls], [true, true, true, 3]);
  const week = await after(7);
  assert.deepEqual([week.audit.advice.at > first.advice.at, week.calls], [true, 5]);
});
