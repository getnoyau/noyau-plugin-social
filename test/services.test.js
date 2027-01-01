import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { readFile } from "../lib/agents.js";
import { gainsOf, nextTotals } from "../lib/gains.js";
import { PROVIDERS } from "../lib/providers/index.js";
import { addDays, dayOf } from "../lib/stats.js";
import { runSnapshots } from "../lib/sync.js";
import { FILE, instructionsFor } from "../ui-src/instructions.js";
import { answerService, KEYS, pageViews, threadsViews } from "./fake-services.js";
import { fakeFetch, KEY } from "./fake-zernio.js";

const manifest = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
const project = "project-abc-0a1b2c";
const other = "project-def-0a1b2c";
const DAY = 86_400_000;
const today = dayOf(Date.now());
const NAMES = { instagram: "atlas.app", facebook: "atlas.page", youtube: "atlas.tv", x: "atlas_hq", threads: "atlas.app" };
const NETWORK = { twitterapis: "x" };
const networkOf = (service) => NETWORK[service] || service;
// Meta checks a token by itself only in the address.
const ITSELF = /^https:\/\/graph\.(?:facebook|threads)\.com\/v[\d.]+\/debug_token\?input_token=[^&]*$/;
const keyOf = (service) => KEYS[service] || KEYS["facebook-person"];

function bench(state = {}) {
  state.requests ||= [];
  const zernio = fakeFetch(state);
  const app = testPlugin({ ...plugin, routes: { ...plugin.routes, "POST /later": ({ body }, ctx) => runSnapshots(ctx, body) } }, {
    permissions: manifest.permissions, accountSchedules: ["snapshots", "insights"], web: async () => ({ status: 200, text: "" }),
    noyau: { projects: { links: () => ({ links: [], truncated: false }), data: () => ({ data: null, updatedAt: null }) } },
    fetch: async (url, init) => {
      assert.ok(!Object.values(KEYS).some((key) => String(url).replace(ITSELF, "").includes(key)), "a key never goes in an address");
      const reply = answerService(new URL(url), init.headers, state);
      return reply ? new Response(JSON.stringify(reply.body), { status: reply.status }) : zernio(url, init);
    },
  });
  const call = async (method, path, options) => { const { status, body } = await app.route(method, path, options); return status === 200 ? body : { status, ...body }; };
  return {
    app, state, call,
    connect: (service, key = keyOf(service)) => call("PUT", `/connections/${service}`, { body: { key } }),
    add: (network, handle = NAMES[network], where = project) => call("POST", "/accounts", { body: { project: where, items: [{ network, handle }] } }),
    row: async (where = project) => (await call("GET", "/accounts", { query: { project: where } })).accounts[0],
    card: async () => (await call("GET", "/dashboard", { query: { project } })).cards[0],
    audit: async () => { await call("POST", "/audit", { body: { project } }); await app.schedule("insights", { as: "test" }); return call("GET", "/audit", { query: { project } }); },
    grid: async (network) => { const { accounts } = await call("GET", "/profiles", { query: { project } }); return call("POST", "/profile/sync", { body: { project, account: accounts.find((account) => account.network === network).id } }); },
    history: () => { const all = app.storage(); return all[Object.keys(all).find((name) => name.startsWith("history."))] || {}; },
    // A run as it would be some days from now.
    later: (days) => app.route("POST", "/later", { body: { now: Date.now() + days * DAY } }),
  };
}

test("each service can be connected from outside, and only with its declared host", () => {
  assert.deepEqual(manifest.contributes.connections.map(({ id, create = null }) => [id, create]), PROVIDERS.map(({ id, creates }) => [id, creates ? id : null]), "the page offers exactly what the manifest declares");
  assert.deepEqual(manifest.contributes.connections.map(({ id, route, field }) => [id, route, field]), PROVIDERS.map(({ id }) => [id, `PUT /connections/${id}`, "key"]));
});

for (const service of ["instagram", "facebook", "threads", "youtube", "x", "twitterapis"]) {
  const name = PROVIDERS.find(({ id }) => id === service).name;

  test(`${name}: a refused key is said and not kept; a good one is sealed and links the account already followed`, async () => {
    const { app, call, connect, add, row, card, state } = bench();
    await add(networkOf(service));
    const refused = await connect(service, "wrong-key-value-1");
    assert.deepEqual([refused.status, refused.code], [422, "key"]);
    assert.match(refused.error, new RegExp(`^${name} refused the`));
    assert.ok(!JSON.stringify(refused).includes("private words"));
    assert.equal((await call("GET", "/connections")).services.find(({ id }) => id === service).connected, false);

    const reply = await connect(service);
    assert.equal(reply.services.find(({ id }) => id === service).connected, true);
    const account = await row();
    assert.ok(account.links[service]);
    assert.deepEqual([account.status.ok, account.status.source, account.status.error], [true, service, undefined]);
    assert.equal((await card()).followers, { instagram: 5200, facebook: 900, threads: 640, youtube: 3100 }[service] || 2400);
    const asked = state.asked.filter((address) => !/^threads \/v1\.0\/debug_token\?/.test(address));
    assert.ok(!JSON.stringify([reply, account, app.storage(), asked]).includes(keyOf(service)), "the key stays sealed");
    assert.ok(!JSON.stringify([reply, app.storage()]).includes(KEYS["facebook-page"]), "nor does the key of a Page leave the service");
  });

  test(`${name}: an account it does not know says so`, async () => {
    const { connect, add, row } = bench();
    await add(networkOf(service), "nobody_here");
    await connect(service);
    const { status } = await row();
    assert.equal(status.ok, false);
    assert.match(status.note || status.error, { instagram: /is not for this account/, threads: /is not for this account/, facebook: /does not manage this Page/, youtube: /does not know this channel/ }[service] || /does not know this account/);
  });

  test(`${name}: when it fails the last figures stay`, async () => {
    const { connect, add, row, card, state, later } = bench();
    await add(networkOf(service));
    await connect(service);
    const { followers } = await card();
    state.down = service;
    await later(1);
    assert.match((await row()).status.error, /The last figures are kept/);
    assert.equal((await card()).followers, followers);
  });
}

test("Instagram: every figure of each day, and one refused figure keeps the others", async () => {
  const whole = bench();
  await whole.add("instagram");
  await whole.connect("instagram");
  const { at: _at, ...values } = whole.history()[today].instagram;
  assert.deepEqual(values, { followers: 5200, posts: 41, views: 1000, reach: 800, likes: 60, comments: 10, shares: 5, saves: 5 });
  assert.equal(Object.keys(whole.history()).length, 30);
  assert.equal((await whole.card()).engagement, 80 / 1000);
  whole.state.asked.length = 0;
  await whole.call("POST", "/refresh");
  assert.equal(whole.state.asked.filter((line) => line.includes("/insights")).length, 4, "then only the days that still change");

  const part = bench({ missingMetric: "saves" });
  await part.add("instagram");
  await part.connect("instagram");
  const days = part.history();
  assert.deepEqual([days[today].instagram.followers, days[today].instagram.likes, days[today].instagram.saves, days[addDays(today, -3)].instagram.views], [5200, 60, undefined, 1000]);
  assert.deepEqual([(await part.row()).status.ok, (await part.row()).status.partial], [true, true]);
});

test("Instagram: the token is renewed before its end, once, and an ended one is said", async () => {
  const { app, connect, add, row, state, later } = bench();
  const renewed = () => state.asked.filter((line) => line.includes("refresh_access_token")).length;
  await add("instagram");
  await connect("instagram");
  assert.equal(renewed(), 1, "the first renewal tells the end date");
  await later(1);
  await later(40);
  assert.equal(renewed(), 1);
  await later(51);
  assert.equal(renewed(), 2);
  assert.equal((await row()).status.ok, true, "the new token is the one used");
  assert.ok(!JSON.stringify(app.storage()).includes(KEYS.instagram));
  state.instagramToken = "replaced-elsewhere";
  await later(60);
  assert.match((await row()).status.error, /it expired, was revoked or is incomplete/);
});

const unifiedKey = KEYS["instagram-unified"];
const askedOf = (state, host) => state.asked.filter((line) => line.startsWith(`${host} `));

for (const [start, unifiedToken] of [["EAA", unifiedKey], ["EAB", KEYS["instagram-unified-eab"]]]) test(`Instagram, Unified Login, a token that starts with ${start}: every account of the token, each with its own figures, and only on its own host`, async () => {
  const beacon = { id: "178400002", username: "beacon.app" };
  const { app, state, call, connect, add, history, later, row } = bench({ unified: { accounts: [{ id: "178400001", username: "atlas.app" }, beacon] } });
  await add("instagram");
  await add("instagram", "beacon.app");
  const reply = await connect("instagram", unifiedToken);
  assert.equal(reply.services.find(({ id }) => id === "instagram").connected, true);
  const { accounts } = await call("GET", "/accounts", { query: { project } });
  assert.deepEqual(accounts.map(({ handle, links, status }) => [handle, links.instagram, status.ok, status.source, status.partial]), [["atlas.app", "178400001", true, "instagram", undefined], ["beacon.app", beacon.id, true, "instagram", undefined]]);
  const { at: _at, ...values } = history()[today].instagram;
  assert.deepEqual(values, { followers: 5200, posts: 41, views: 1000, reach: 800, likes: 60, comments: 10, shares: 5, saves: 5 });
  assert.equal(Object.keys(history()).length, 30);
  await later(40);
  assert.equal((await row()).status.ok, true);
  assert.deepEqual(askedOf(state, "instagram"), [], "the token never goes to the host of the other login, not even to be renewed");
  assert.ok(askedOf(state, "facebook").every((line) => !/ \/v[\d.]+\/me(?:\?|\/insights)/.test(line)), "/me is not an Instagram account");
  assert.ok(!JSON.stringify([reply, accounts, app.storage(), state.asked]).includes(unifiedToken), "the key stays sealed");
});

test("Instagram: a refused token goes to one host only, the one its first letters name", async () => {
  for (const [key, host, other] of [["EABwrongtoken0001", "facebook", "instagram"], ["EAAwrongtoken0001", "facebook", "instagram"], ["IGAAwrongtoken001", "instagram", "facebook"], ["EA1wrongtoken0001", "instagram", "facebook"]]) {
    const { connect, state } = bench();
    assert.match((await connect("instagram", key)).error, /^Instagram refused the access token/, key);
    assert.deepEqual([askedOf(state, host).length > 0, askedOf(state, other)], [true, []], key);
  }
});

test("Facebook: a token that starts with EAB is read like the others", async () => {
  const { connect, add, row } = bench({ facebookToken: "EABfakeperson0001" });
  await add("facebook", "atlas.page");
  assert.equal((await connect("facebook", "EABfakeperson0001")).services.find(({ id }) => id === "facebook").connected, true);
  assert.equal((await row()).status.ok, true);
});

test("Instagram: a new kind of token takes the place of the old one and keeps the link and the figures", async () => {
  const { state, connect, add, row, card, history, later } = bench();
  await add("instagram");
  await connect("instagram");
  const before = await row();
  const days = Object.keys(history()).length;
  state.asked.length = 0;
  await connect("instagram", unifiedKey);
  await later(1);
  const after = await row();
  assert.deepEqual([after.id, after.links, after.status.ok], [before.id, before.links, true]);
  assert.equal(Object.keys(history()).length, days + 1);
  assert.equal((await card()).followers, 5200);
  assert.deepEqual(askedOf(state, "instagram"), []);
});

test("Instagram, Unified Login: a missing right, no account and a token of Facebook each say what to do", async () => {
  for (const [given, key, expected] of [
    [{ unified: { lacks: "instagram_basic" } }, unifiedKey, /needs instagram_basic and instagram_manage_insights/],
    [{ unified: { lacks: "instagram_manage_insights" } }, unifiedKey, /needs instagram_basic and instagram_manage_insights/],
    [{ unified: { accounts: [] } }, unifiedKey, /gives no Instagram account/],
    [{}, KEYS["facebook-page"], /gives no Instagram account.*Facebook Page does not work here/],
    [{}, "EAAwrongtoken0001", /^Instagram refused the access token/],
  ]) {
    const { call, connect, state } = bench(given);
    const refused = await connect("instagram", key);
    assert.equal(refused.status, 422);
    assert.match(refused.error, expected);
    assert.ok(!JSON.stringify(refused).includes("private words"));
    assert.equal((await call("GET", "/connections")).services.find(({ id }) => id === "instagram").connected, false);
    assert.deepEqual(askedOf(state, "instagram"), []);
  }
});

test("Instagram, Unified Login: a limit when connecting does not refuse the token; an ended one is said", async () => {
  const { state, connect, add, row, later } = bench();
  await add("instagram");
  state.missingMetric = "views";
  assert.equal((await connect("instagram", unifiedKey)).services.find(({ id }) => id === "instagram").connected, true);
  assert.deepEqual([(await row()).status.ok, (await row()).status.partial], [true, true]);
  state.unifiedEnded = true;
  await later(1);
  assert.match((await row()).status.error, /it expired, was revoked or is incomplete/);
});

test("Instagram, Unified Login: a right that one account lacks later is said on it, with its followers, and leaves the others alone", async () => {
  const atlas = { id: "178400001", username: "atlas.app" };
  const { state, call, connect, add, history, later } = bench({ unified: { accounts: [atlas, { id: "178400002", username: "beacon.app" }] } });
  await add("instagram");
  await add("instagram", "beacon.app");
  await connect("instagram", unifiedKey);
  atlas.lacks = true;
  await later(1);
  const [first, second] = (await call("GET", "/accounts", { query: { project } })).accounts;
  assert.match(first.status.error, /lacks a permission: it needs instagram_basic and instagram_manage_insights/);
  assert.equal(second.status.ok, true);
  assert.deepEqual([history()[addDays(today, 1)].instagram.followers, history()[addDays(today, 1)].instagram.views], [5200, undefined]);
  assert.equal(state.asked.some((line) => line.startsWith("instagram ")), false);
});

test("Facebook: the token of a person or of a Page; plays that cannot be read keep the rest; a reel counts once", async () => {
  const none = bench({ noPages: true });
  assert.match((await none.connect("facebook")).error, /does not manage a Page/);
  for (const key of [KEYS["facebook-person"], KEYS["facebook-page"]]) {
    const { add, connect, history, later, state, row } = bench();
    await add("facebook");
    await connect("facebook", key);
    state.growth = 7;
    await later(1);
    const { at: _at, ...gained } = history()[dayOf(Date.now() + DAY)].facebook;
    assert.deepEqual(gained, { followers: 900, views: 7, likes: 7, comments: 0, shares: 0 });
    state.noPlays = true;
    state.growth = 9;
    await later(2);
    const next = history()[dayOf(Date.now() + 2 * DAY)].facebook;
    assert.deepEqual([next.followers, next.likes, next.views, (await row()).status.partial], [900, 2, undefined, true]);
  }
});

const figuresIn = ({ posts }) => posts.map(({ format, url, views, reach, likes, comments, shares, saves }) => [format, url, views, reach, likes, comments, shares, saves]);
const tilesIn = ({ current, error }) => [error, current.map(({ kind, text, url, thumb }) => [kind, text, url, Boolean(thumb)])];

test("Facebook: the views and reach of each day, and the posts of the Page with their figures", async () => {
  const { add, audit, connect, grid, history, row } = bench({ pageViews: true, writtenPost: true });
  await add("facebook");
  await connect("facebook");
  const days = history();
  const [yesterday, oldest] = [addDays(today, -2), addDays(today, -80)];
  for (const date of [yesterday, oldest]) assert.deepEqual([days[date].facebook.views, days[date].facebook.reach], [pageViews(Date.parse(date)), pageViews(Date.parse(date)) - 100], date);
  assert.deepEqual([days[today].facebook.followers, days[today].facebook.views, (await row()).status.lacking], [900, undefined, undefined], "the day is not over");
  // The reel is in both lists of Facebook: once here. Its reach is not given, and not said to be 0.
  assert.deepEqual(figuresIn(await audit()), [
    ["video", "https://www.facebook.com/reel/7001/", 600, undefined, 20, 3, 4, undefined],
    ["image", "https://www.facebook.com/1001/posts/2", 300, 210, 9, 1, 2, undefined],
  ]);
  assert.deepEqual(tilesIn(await grid("facebook")), [null, [["video", "A week in one minute", "https://www.facebook.com/reel/7001/", true], ["image", "Three boards #planning", "https://www.facebook.com/1001/posts/2", true]]]);
});

test("Facebook: the views of the Page already hold the plays of its reels", async () => {
  const { add, connect, history, later, state } = bench({ pageViews: true });
  await add("facebook");
  await connect("facebook");
  state.growth = 7;
  await later(1);
  const next = history()[dayOf(Date.now() + DAY)].facebook;
  assert.deepEqual([next.likes, next.views], [7, undefined]);
});

test("Facebook: a reach that is refused, not allowed or not given is said in words, and the rest stays", async () => {
  for (const [state, said, views] of [
    [{ pageViews: true, refusedPageMetric: "page_total_media_view_unique" }, /does not give the reach of this Page/, true],
    [{ noInsights: true }, /views and reach .* lacks the permission read_insights/, false],
    [{}, /gave no views and reach/, false],
  ]) {
    const { add, connect, history, row } = bench(state);
    await add("facebook");
    await connect("facebook");
    const { status } = await row();
    assert.equal(status.ok, true);
    assert.match(status.lacking, said);
    const day = history()[addDays(today, -2)]?.facebook || {};
    assert.deepEqual([history()[today].facebook.followers, day.views !== undefined, "reach" in day], [900, views, false]);
  }
});

test("Instagram: the posts of both kinds of token with their figures; a refused figure or an old post leaves the others", async () => {
  for (const key of ["instagram", "instagram-unified"]) {
    const { add, audit, connect, grid } = bench();
    await add("instagram");
    await connect("instagram", KEYS[key]);
    assert.deepEqual(figuresIn(await audit()), [
      ["video", "https://www.instagram.com/reel/one/", 900, 700, 40, 6, 6, 8],
      ["carousel", "https://www.instagram.com/p/two/", 900, 700, 20, 2, 6, 8],
    ], key);
    assert.deepEqual(tilesIn(await grid("instagram")), [null, [["video", "A calm week #planning", "https://www.instagram.com/reel/one/", true], ["album", "Three boards", "https://www.instagram.com/p/two/", true]]]);
  }
  const part = bench({ missingPostMetric: "shares" });
  await part.add("instagram");
  await part.connect("instagram");
  assert.deepEqual((await part.audit()).posts.map(({ views, shares }) => [views, shares]), [[900, undefined], [900, undefined]]);
  const old = bench({ oldPost: true });
  await old.add("instagram");
  await old.connect("instagram");
  assert.deepEqual((await old.audit()).posts.map(({ views, likes }) => [views, likes]), [[undefined, null], [900, 40], [900, 20]]);
});

test("audit: the refused key of one service leaves the posts of the others, and says so", async () => {
  const { add, audit, connect, state } = bench();
  await add("instagram");
  await add("facebook");
  await connect("instagram");
  await connect("facebook");
  state.facebookToken = "another token";
  const { error, posts, skipped } = await audit();
  assert.deepEqual([error, [...new Set(posts.map(({ network }) => network))], skipped.map(({ label, action }) => [label, action])], [null, ["instagram"], [["Facebook @atlas.page", "connections"]]]);
});

const PAGE_KEY = { access_token: KEYS["facebook-page"] };
const scoped = (...ids) => ["pages_show_list", "pages_read_engagement", "pages_manage_posts"].map((scope) => ({ scope, target_ids: ids }));
const DOWN = { status: 503, body: { error: { message: "private words of the service" } } };
const LIMITED = { status: 400, body: { error: { message: "private words of the service", code: 4 } } };
const REFUSED = { status: 403, body: { error: { message: "private words of the service", code: 10 } } };

test("Facebook: a Page of a business portfolio, absent from the list, is found by what the token says of itself", async () => {
  const { app, state, call, add, connect, history, row } = bench({ noPages: true, scopes: scoped("1001"), portfolio: { 1001: PAGE_KEY } });
  await add("facebook");
  const reply = await connect("facebook");
  const service = reply.services.find(({ id }) => id === "facebook");
  assert.deepEqual([service.connected, service.accounts.map(({ handle, publishes }) => [handle, publishes])], [true, [["atlas.page", null]]], "without its tasks, nobody knows whether the key can publish");
  assert.equal((await row()).status.ok, true);
  assert.equal(history()[today].facebook.followers, 900);
  assert.ok(!JSON.stringify([reply, await call("GET", "/accounts", { query: { project } }), app.storage()]).match(/EA[AB]fake|private words/));
  assert.ok(askedOf(state, "facebook").every((line) => !line.includes("business")));
});

test("Facebook: whether a key can publish on a Page of a portfolio is no without the permission for it, else unknown, never yes", async () => {
  const [list, , posting] = scoped("1001");
  for (const [given, expected] of [
    [{ scopes: [list, posting] }, null], [{ scopes: [list, { scope: "pages_manage_posts" }] }, null], [{ scopes: [list], plainScopes: ["pages_manage_posts"] }, null],
    [{ scopes: [list] }, false], [{ scopes: [list, { scope: "pages_manage_posts", target_ids: ["1002"] }] }, false],
  ]) {
    const { connect } = bench({ noPages: true, publishes: true, portfolio: { 1001: PAGE_KEY }, ...given });
    const service = (await connect("facebook")).services.find(({ id }) => id === "facebook");
    assert.equal(service.accounts[0].publishes, expected, JSON.stringify(given));
    assert.doesNotMatch(JSON.stringify(service), /This key can publish/);
    assert.equal(service.can.includes("publish"), expected === null);
    if (expected === null) assert.equal(service.note, "Facebook does not say whether this key can publish on this Page. Your first post will tell.");
    else assert.match(service.note, /^This key only reads figures/);
  }
  const two = bench({ noPages: true, scopes: scoped("1001", "1002"), portfolio: { 1001: PAGE_KEY, 1002: PAGE_KEY } });
  assert.match((await two.connect("facebook")).services.find(({ id }) => id === "facebook").note, /on these Pages\. Your first post will tell\.$/);
  // Unknown for another reason: it is asked again.
  const down = bench({ publishes: true, permissionsDown: true });
  assert.match((await down.connect("facebook")).services.find(({ id }) => id === "facebook").note, /^Social does not know yet.*It asks again/);
});

test("Facebook: a token whose list holds Pages is not asked about itself", async () => {
  const { state, connect } = bench({ scopes: scoped("1002") });
  await connect("facebook");
  assert.ok(askedOf(state, "facebook").every((line) => !/debug_token|\/1002/.test(line)));
});

test("Facebook: only the Pages of Page permissions are read, once each, 25 at most", async () => {
  const many = Array.from({ length: 40 }, (_, index) => String(2000 + index));
  const { state, connect } = bench({ noPages: true, portfolio: { 1001: PAGE_KEY }, scopes: [
    null, { scope: "instagram_basic", target_ids: ["3001"] }, { scope: "business_management", target_ids: ["3002"] }, { scope: "pages_manage_posts", target_ids: ["3003"] },
    { scope: "pages_show_list", target_ids: ["1001", "1001", 1001, "me", "../me", "1".repeat(33), null] }, { scope: "read_insights" }, { scope: "pages_read_engagement", target_ids: ["1001", ...many] },
  ] });
  await connect("facebook");
  const read = askedOf(state, "facebook").map((line) => / \/v[\d.]+\/([^/?]+)\?fields=id/.exec(line)?.[1]).filter((id) => id && id !== "me");
  assert.deepEqual([...new Set(read)], ["1001", ...many.slice(0, 24)]);
});

test("Facebook: a Page that cannot be read leaves the others", async () => {
  for (const second of [REFUSED, DOWN, LIMITED, { name: "Beacon" }]) {
    const { app, connect } = bench({ noPages: true, scopes: scoped("1002", "1001"), portfolio: { 1002: second, 1001: PAGE_KEY } });
    const reply = await connect("facebook");
    assert.deepEqual(reply.services.find(({ id }) => id === "facebook").accounts.map(({ handle }) => handle), ["atlas.page"]);
    assert.ok(!JSON.stringify([reply, app.storage()]).match(/EA[AB]fake|private words/));
  }
});

test("Facebook: a Page of a portfolio that Meta limits later keeps its figures and its link, and the next Pages are read", async () => {
  const portfolio = { 1002: { ...PAGE_KEY, name: "Beacon", username: "beacon.page", followers_count: 300 }, 1001: PAGE_KEY };
  const { state, call, connect, add, later } = bench({ noPages: true, scopes: scoped("1002", "1001"), portfolio });
  await add("facebook", "beacon.page");
  await add("facebook");
  await connect("facebook");
  for (const [answer, expected] of [[LIMITED, /is limiting requests/], [DOWN, /did not answer correctly/], [REFUSED, /no longer connected to Facebook/]]) {
    state.portfolio = { ...portfolio, 1002: answer };
    await later(1);
    const [first, second] = (await call("GET", "/accounts", { query: { project } })).accounts;
    assert.match(first.status.error, expected);
    assert.deepEqual([first.links.facebook, second.status.ok], ["1002", true]);
  }
});

test("Facebook: without any Page, a limit or a failure is said as such, and only the rest as no Page", async () => {
  const none = /does not manage a Page/;
  for (const [given, expected] of [
    [{}, none], [{ scopes: [{ scope: "pages_show_list" }] }, none], [{ scopes: scoped("1001"), portfolio: { 1001: REFUSED } }, none], [{ scopes: scoped("1001"), portfolio: { 1001: { name: "Atlas" } } }, none],
    [{ scopes: scoped("1001", "1002"), portfolio: { 1001: LIMITED, 1002: REFUSED } }, /is limiting requests/], [{ scopes: scoped("1001"), portfolio: { 1001: DOWN } }, /did not answer correctly/],
    [{ debugAnswer: DOWN }, /did not answer correctly/], [{ debugAnswer: LIMITED }, /is limiting requests/], [{ debugAnswer: REFUSED }, none],
    [{ debugAnswer: { status: 200, body: { data: { is_valid: false } } } }, /refused the access token/],
  ]) {
    const { connect } = bench({ noPages: true, ...given });
    const refused = await connect("facebook");
    assert.match(refused.error || "", expected, JSON.stringify(given));
    assert.ok(!JSON.stringify(refused).match(/EA[AB]fake|private words/));
  }
});

test("Threads: followers, and the views, likes, replies and shares of each of the last 30 days", async () => {
  const { connect, add, history, state } = bench();
  await add("threads");
  await connect("threads");
  const days = history();
  assert.equal(Object.keys(days).length, 30);
  for (const back of [1, 3, 20]) assert.equal(days[addDays(today, -back)].threads.views, threadsViews(Date.parse(addDays(today, -back))));
  const { at: _at, views: _views, ...values } = days[addDays(today, -2)].threads;
  assert.deepEqual(values, { likes: 12, comments: 3, shares: 3 });
  assert.equal(days[today].threads.followers, 640);
  assert.ok(state.asked.every((address) => !address.includes("facebook") && !address.startsWith("instagram")), "the key goes to Threads alone");
});

test("Threads: views that cannot be read stay unknown and keep the rest", async () => {
  const { connect, add, history } = bench({ noThreadsViews: true });
  await add("threads");
  await connect("threads");
  const { views, likes } = history()[addDays(today, -2)].threads;
  assert.deepEqual([views, likes], [undefined, 12]);
});

test("Threads: a missing permission and a token without an account refuse the key; a failure of Meta does not", async () => {
  assert.match((await bench({ threadsScopes: ["threads_basic"] }).connect("threads")).error, /needs threads_basic and threads_manage_insights/);
  // A number may have lost its last digits: never used.
  for (const threadsId of ["", 17841400000000000001]) assert.match((await bench({ threadsId }).connect("threads")).error, /gives no Threads account/);
  assert.equal((await bench({ followersDown: true }).connect("threads")).services.find(({ id }) => id === "threads").connected, true);
});

test("Threads: whether the key can publish is no without the permission, else not confirmed, never yes", async () => {
  const read = async (state) => { const { connect, call, add } = bench(state); await add("threads"); await connect("threads"); return (await call("GET", "/connections", { query: { project } })).services.find(({ id }) => id === "threads"); };
  const reads = await read({ threadsScopes: ["threads_basic", "threads_manage_insights"] });
  assert.deepEqual([reads.can, reads.accounts[0].publishes], [["stats"], false]);
  assert.match(reads.note, /^This key only reads figures\. To publish, create a key that also has threads_content_publish/);
  for (const state of [{}, { scopesDown: true }]) {
    const { can, accounts, note } = await read(state);
    assert.deepEqual([can, accounts[0].publishes, note], [["stats", "publish"], null, "Social cannot confirm that this key can publish. Your first post will tell."]);
  }
});

test("Threads: the token is renewed before its end", async () => {
  const { connect, add, row, state, later } = bench();
  await add("threads");
  await connect("threads");
  await later(2);
  assert.equal(state.threadsToken, `${KEYS.threads}-renewed`);
  const { status } = await row();
  assert.deepEqual([status.ok, status.source], [true, "threads"]);
});

test("YouTube: hidden subscribers stay unknown, and videos that cannot be read keep the subscribers", async () => {
  const { add, connect, history, later, state, row } = bench();
  await add("youtube");
  await connect("youtube");
  assert.deepEqual([history()[today].youtube.followers, history()[today].youtube.posts, history()[today].youtube.views], [3100, 2, undefined], "a running total is not a figure of the day");
  state.growth = 10;
  await later(1);
  const gained = history()[dayOf(Date.now() + DAY)].youtube;
  assert.deepEqual([gained.views, gained.likes, gained.comments], [20, 10, 0]);
  state.noVideos = true;
  await later(2);
  assert.equal(history()[dayOf(Date.now() + 2 * DAY)].youtube.followers, 3100);
  assert.deepEqual([(await row()).status.ok, (await row()).status.partial], [true, true]);
  state.quota = true;
  await later(3);
  assert.match((await row()).status.error, /daily quota/);

  const hidden = bench({ hidden: true });
  await hidden.add("youtube");
  await hidden.connect("youtube");
  assert.deepEqual([hidden.history()[today].youtube.followers, hidden.history()[today].youtube.posts], [undefined, 2]);
});

for (const service of ["x", "twitterapis"]) {
  const reads = (state) => state.asked.filter((line) => /by\/username|user\/info/.test(line)).length;

  test(`${service}: billed reads: one a day for each account, whatever asks; posts that fail keep the followers`, async () => {
    const { add, connect, call, card, later, state, history, row } = bench({ noPosts: true });
    await add("x");
    await connect(service);
    assert.equal(reads(state), 1);
    assert.deepEqual([(await card()).followers, (await row()).status.partial], [2400, true]);
    assert.match((await card()).source, /, billed per read$/);
    await call("POST", "/refresh");
    await add("x", "Atlas_HQ", other);
    await later(0.8);
    assert.equal(reads(state), 1, "Refresh and the same account in another project use the last answer");
    assert.equal((await row(other)).status.source, service);
    state.noPosts = false;
    await later(1);
    state.growth = 40;
    await later(2);
    assert.equal(reads(state), 3);
    const { views, likes, shares } = history()[dayOf(Date.now() + 2 * DAY)][service];
    assert.deepEqual([views, likes, shares], [40, 40, 0]);
  });
}

test("TwitterAPIs without capacity: nothing was billed, so the next update asks again", async () => {
  const { add, connect, row, card, later, state } = bench();
  await add("x");
  await connect("twitterapis");
  state.noCapacity = true;
  await later(1);
  assert.match((await row()).status.error, /no capacity right now\. The last figures are kept/);
  assert.equal((await card()).followers, 2400);
  state.noCapacity = false;
  await later(1.1);
  assert.equal((await row()).status.ok, true);
});

test("several services: one failing keeps the others, and a paid one is not asked while another serves the account", async () => {
  const { connect, call, state, add } = bench();
  await call("POST", "/accounts", { body: { project, items: ["instagram", "x", "youtube"].map((network) => ({ network, handle: NAMES[network] })) } });
  await connect("zernio", KEY);
  await connect("youtube");
  await connect("twitterapis");
  assert.equal(state.asked.filter((line) => line.includes("/twitter/")).length, 0);
  state.quota = true;
  await call("POST", "/refresh");
  const { accounts } = await call("GET", "/accounts", { query: { project } });
  assert.deepEqual(accounts.map(({ network, status }) => [network, status.ok]), [["instagram", true], ["x", true], ["youtube", false]]);
  const choice = accounts.find(({ network }) => network === "x");
  await call("PATCH", `/accounts/${choice.id}`, { body: { project, network: "x", handle: choice.handle, links: { twitterapis: null } } });
  await call("POST", "/refresh");
  const after = (await call("GET", "/accounts", { query: { project } })).accounts.find(({ network }) => network === "x");
  assert.deepEqual([after.links.twitterapis, after.unlinked], [undefined, ["twitterapis"]], "a choice of the user stays");
  await add("x", "someone_else", other);
});

test("gains: from one day to the next, never from an unknown past", () => {
  const at = Date.parse("2026-03-10T08:00:00Z");
  const first = nextTotals(null, [{ id: "a", at: "2026-03-01T00:00:00Z", views: 100, likes: 5 }], at);
  assert.deepEqual(gainsOf(first.base, [{ id: "a", views: 100 }]), {});
  const posts = [{ id: "a", at: "2026-03-01T00:00:00Z", views: 130, likes: 4 }, { id: "new", at: "2026-03-10T12:00:00Z", views: 50, likes: 2 }, { id: "old", at: "2026-02-01T00:00:00Z", views: 9999, likes: 99 }];
  const second = nextTotals(first, posts, at + DAY);
  assert.deepEqual(gainsOf(second.base, posts), { views: 80, likes: 2 });
  const again = nextTotals(second, posts, at + DAY + 3_600_000);
  assert.deepEqual(gainsOf(again.base, posts), { views: 80, likes: 2 }, "read twice the same day: the same figures");
  assert.deepEqual(gainsOf(second.base, [{ id: "a", likes: 9 }, { id: "new", at: "2026-03-10T12:00:00Z", views: 50, likes: 2 }]), { likes: 6 }, "no views when some are unknown");
  assert.equal(nextTotals(second, posts, at + 30 * DAY).base, null, "weeks never land on one day");
});

test("the instructions for an agent give a file this plugin reads whole", async () => {
  const accounts = [{ network: "x", handle: "atlas_hq" }, { network: "linkedin", handle: "company/atlas" }];
  const text = instructionsFor(accounts, today);
  const data = JSON.parse(text.slice(text.indexOf("{\n"), text.indexOf("\n}\n") + 2));
  const file = await readFile({ noyau: { projects: { data: async () => ({ data, updatedAt: new Date().toISOString() }) } } }, project);
  assert.deepEqual([file.error, file.accounts.map(({ network, handle, days }) => [network, handle, days.get(today).followers]), file.posts.length, /"planned"/.test(text)], [null, [["x", "atlas_hq", 1300], ["linkedin", "company/atlas", 1300]], 1, true]);
  assert.ok(text.includes(FILE) && /Once a day/.test(text) && /Never put a key/.test(text));
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.ok(readme.includes(FILE));
});

test("X without credits: the token is accepted, and the reason is said until some are bought", async () => {
  const { connect, add, row, state } = bench({ xCredits: 0 });
  await add("x");
  assert.equal((await connect("x")).services.find(({ id }) => id === "x").connected, true);
  const { status } = await row();
  assert.equal(status.ok, false);
  assert.match(status.error, /no prepaid credits left.*console\.x\.com/);
  assert.ok(state.asked.includes("x /2/usage/tweets"));
});
