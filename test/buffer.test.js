import assert from "node:assert/strict";
import test from "node:test";
import { bench, DAY, HOUR, inMs, MINUTE, project } from "./buffer-bench.js";
import { BUFFER_KEY, CHANNELS, publishDue, SCOPES, sentPosts } from "./fake-buffer.js";

const SECRET = /private words of Buffer/;
const image = { type: "image", url: "https://cdn.example.com/launch.jpg" };

test("Buffer connects with one key, kept out of every answer, and lists its channels", async () => {
  const { app, state, call, enter } = await bench({}, { connect: false });
  const reply = await enter(` ${BUFFER_KEY}\n`);
  assert.equal(reply.services.find(({ id }) => id === "buffer").connected, true);
  assert.equal(state.requests.length, 2, "the account, then its channels");
  const { accounts } = await call("POST", "/accounts", { body: { project, items: [{ network: "instagram", handle: "atlas.app" }, { network: "x", handle: "atlas_hq" }] } });
  assert.equal(accounts.length, 2);
  assert.equal(state.requests.filter(({ query }) => /channels\(/.test(query)).length, 1, "what was just read is kept");
  assert.ok(!JSON.stringify([reply, accounts, app.storage()]).includes(BUFFER_KEY));
});

test("a refused key and a missing permission say what to do", async () => {
  const { state, enter } = await bench({}, { connect: false });
  const wrong = await enter("another-key");
  assert.deepEqual([wrong.code, /Buffer refused the API key/.test(wrong.error), SECRET.test(wrong.error)], ["key", true, false]);
  state.scopes = SCOPES.filter((scope) => scope !== "account:read");
  assert.match((await enter()).error, /lacks the permission account:read/);
});

test("each missing permission is named when it is needed, with or without the header", async () => {
  for (const headers of [false, true]) {
    const { state, call, create, schedule, instagram } = await bench({ headers });
    const without = (missing) => { state.scopes = SCOPES.filter((scope) => scope !== missing); };
    without("posts:write");
    assert.match((await schedule((await create()).id)).error, /lacks the permission posts:write/);
    without("assets:write");
    assert.match((await call("POST", "/media", { body: { project, accounts: [instagram], file: "photo" } })).error, /lacks the permission assets:write/);
  }
});

test("schedule, move, cancel: one Buffer post for each account, one post in the calendar", async () => {
  const { app, state, call, body, plan, sync, instagram, x, linkedin } = await bench();
  const post = await plan({ accounts: [instagram, x], media: [image] });
  assert.deepEqual(state.posts.map(({ channelId, dueAt, text }) => [channelId, dueAt, text]), [[CHANNELS[0].id, post.at, "Hello"], [CHANNELS[1].id, post.at, "Hello"]]);
  assert.deepEqual(state.posts[0].metadata, { instagram: { type: "post", shouldShareToFeed: true } });
  let board = await sync();
  assert.deepEqual([board.error, board.posts.map(({ id }) => id)], [null, [post.id]], "its two parts are not shown as posts made elsewhere");

  const at = inMs(3 * DAY);
  const ids = state.posts.map(({ id }) => id);
  const moved = await call("POST", `/posts/${post.id}/move`, { body: { project, at } });
  assert.deepEqual([moved.post.at, state.posts.map(({ id, dueAt }) => [id, dueAt])], [at, ids.map((id) => [id, at])]);

  const changed = await call("PATCH", `/posts/${post.id}`, { body: body({ at, text: "New", accounts: [x, linkedin], media: [image] }) });
  assert.deepEqual(changed.post.targets.map(({ network }) => network), ["x", "linkedin"]);
  assert.deepEqual(state.posts.map(({ channelId, text }) => [channelId, text]), [[CHANNELS[1].id, "New"], [CHANNELS[2].id, "New"]]);
  board = await sync();
  assert.equal(board.posts.length, 1);

  const cancelled = await call("POST", `/posts/${post.id}/cancel`, { body: { project } });
  assert.deepEqual([cancelled.post.status, state.posts.length], ["cancelled", 0]);
  assert.ok(!JSON.stringify([board, app.storage()]).includes(BUFFER_KEY));
  assert.ok(!JSON.stringify(board).includes(CHANNELS[1].id), "Buffer's ids stay on the server");
});

test("images and videos from the device go to Buffer and are attached by their id", async () => {
  const { state, call, plan, instagram } = await bench();
  const add = (file) => call("POST", "/media", { body: { project, accounts: [instagram], file } });
  const photo = (await add("photo")).media;
  const video = (await add("video")).media;
  assert.deepEqual([photo.type, video.type], ["image", "video"]);
  assert.deepEqual(state.uploads.map(({ filename, size }) => [filename, size]), [["beach é.jpg", 2_000_000], ["clip.mp4", 60_000_000]]);
  await plan({ accounts: [instagram], media: [photo, video] });
  assert.deepEqual(state.posts[0].assets.map(({ id, type }) => [id, type]), [...state.assets.values()].map(({ id, type }) => [id, type]));
  assert.equal(state.uploads.length, 2, "nothing is copied again");
  await plan({ accounts: [instagram], media: [video] });
  assert.equal(state.posts[1].metadata.instagram.type, "reel");
});

test("a file above 100 MB is refused before it is sent", async () => {
  const { state, call } = await bench();
  const reply = await call("POST", "/media", { body: { file: "huge" } });
  assert.match(reply.error, /larger than 100 MB/);
  assert.equal(state.uploads.length, 0);
});

test("a file added by link is copied once, and a slow copy asks to try again", async () => {
  const { state, create, schedule, plan } = await bench({ slow: true });
  const post = await create({ media: [image] });
  const early = await schedule(post.id);
  assert.match(early.error, /still receiving a file/);
  for (const asset of state.assets.values()) asset.status = "ready";
  assert.equal((await schedule(post.id)).post?.status, "scheduled");
  await plan({ media: [image] });
  assert.deepEqual(state.uploads.map(({ url }) => url), [image.url]);
});

test("a full queue says so, and no account keeps half of the post", async () => {
  const { state, create, schedule, plan, x, linkedin } = await bench({ queue: 1 });
  await plan({ accounts: [x] });
  const reply = await schedule((await create({ accounts: [linkedin, x] })).id);
  assert.deepEqual(reply.issues.map(({ label }) => label), ["X"]);
  assert.match(reply.issues[0].message, /queue of this account is full in Buffer: 1 scheduled posts? at most/);
  assert.deepEqual(state.posts.map(({ channelId }) => channelId), [CHANNELS[1].id], "the LinkedIn part was taken back");
});

test("the reason of a network is shown without ids, and the post stays a draft", async () => {
  const { state, call, create, schedule, x } = await bench();
  const post = await create({ text: "a".repeat(300), accounts: [x] });
  const reply = await schedule(post.id);
  assert.match(reply.issues[0].message, /too long for Twitter: 300 of 280/);
  assert.ok(!/65c0/.test(reply.issues[0].message));
  assert.equal((await call("GET", `/posts/${post.id}`, { query: { project } })).post.status, "draft");
  assert.equal(state.posts.length, 0);
});

test("a limit of Buffer is told with its delay, and nothing more is sent until it lifts", async () => {
  for (const [headers, delay] of [[true, /about 13 minutes/], [false, /about 15 minutes/]]) {
    const { state, create, schedule, asked } = await bench({ headers });
    const post = await create();
    state.limit = "15m";
    const reply = await schedule(post.id);
    assert.deepEqual([reply.status, reply.code], [429, "busy"]);
    assert.match(reply.error, /Buffer's limit of requests for 15 minutes is reached/);
    assert.match(reply.error, delay);
    assert.equal(asked(), 1);
    await schedule(post.id);
    assert.equal(asked(), 0);
  }
});

test("the last requests of a month are kept for posts, and the calendar shows what it knew", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 2, 2, 9) });
  const { state, plan, sync, asked } = await bench({ headers: true, left: 900 });
  const post = await plan({ at: inMs(5 * DAY) });
  await sync();
  state.left = 100;
  t.mock.timers.tick(2 * HOUR);
  await sync();
  t.mock.timers.tick(2 * HOUR);
  asked();
  const board = await sync();
  assert.equal(asked(), 0, "no reading with the reserve");
  assert.match(board.error, /Almost all of Buffer's requests for 30 days/);
  assert.deepEqual(board.posts.map(({ id, status }) => [id, status]), [[post.id, "scheduled"]]);
  await plan({ at: inMs(6 * DAY) });
});

test("a lost answer is never sent twice", async () => {
  const { state, create, schedule, x, linkedin } = await bench();
  const post = await create({ accounts: [x, linkedin] });
  state.drop = true;
  assert.equal((await schedule(post.id)).code, "unsure");
  assert.equal(state.posts.length, 2);
  assert.equal((await schedule(post.id)).post?.status, "scheduled");
  assert.equal(state.posts.length, 2);
});

test("after a lost answer, half a post is taken back before the whole is sent", async () => {
  const { state, create, schedule, x, linkedin } = await bench();
  const post = await create({ accounts: [x, linkedin] });
  state.drop = true;
  await schedule(post.id);
  state.posts.pop();
  assert.equal((await schedule(post.id)).post?.status, "scheduled");
  assert.deepEqual(state.posts.map(({ channelId }) => channelId), [CHANNELS[1].id, CHANNELS[2].id]);
});

test("the result is read when the post is due, and a refusal notifies once", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 2, 2, 9) });
  const { app, state, call, plan, asked, notices, x, linkedin } = await bench();
  const post = await plan({ accounts: [x, linkedin], at: inMs(HOUR) });
  asked();
  await app.schedule("posts", { as: "test" });
  assert.equal(asked(), 0, "nothing is due");
  t.mock.timers.tick(HOUR + 2 * MINUTE);
  publishDue(state);
  Object.assign(state.posts[1], { status: "error", sentAt: null, externalLink: null, error: { message: "LinkedIn refused the image" } });
  for (let run = 0; run < 3; run += 1) { await app.schedule("posts", { as: "test" }); t.mock.timers.tick(15 * MINUTE); }
  assert.equal(asked(), 1, "both accounts in one request, then never again");
  const read = (await call("GET", `/posts/${post.id}`, { query: { project } })).post;
  assert.deepEqual(read.targets.map(({ status, error }) => [status, error]), [["published", null], ["failed", "LinkedIn refused the image"]]);
  assert.equal(notices.length, 1);
});

test("the figures of posts are kept, a 0 the network left out is unknown, and followers are never claimed", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 2, 2, 9) });
  const { app, state, call, instagram, asked } = await bench({ posts: sentPosts() });
  t.mock.timers.tick(DAY);
  state.posts = sentPosts(Date.now() - DAY, CHANNELS[0].id, 5);
  asked();
  await app.schedule("snapshots", { as: "test" });
  const figures = state.requests.splice(0).filter(({ query }) => /metrics/.test(query));
  assert.equal(figures.length, 1, "all the channels in one request");
  const history = Object.values(app.storage()[`history.${instagram}`]).map(({ buffer }) => buffer).filter(Boolean);
  const last = history.at(-1);
  assert.equal(last.views, 6 * 50);
  assert.equal(last.likes, 6 * 5);
  assert.ok(!("reach" in last), "0 people reached is not a figure");
  assert.ok(history.every((day) => !("followers" in day)));
  const { accounts } = await call("GET", "/accounts", { query: { project } });
  const row = accounts.find(({ id }) => id === instagram);
  assert.deepEqual([row.status.ok, row.status.code, row.status.note], [true, "no-followers", "Buffer does not give the number of followers"]);
  assert.ok(!/"followers":0/.test(JSON.stringify(await call("GET", "/dashboard", { query: { project } }))));
});

test("another Buffer account starts again, the same one keeps its count of requests", async () => {
  const { app, state, enter } = await bench();
  const count = () => Object.values(app.storage()["buffer.usage"].hours).reduce((total, value) => total + value, 0);
  const before = count();
  state.key = "second-key-of-the-same-account";
  await enter(state.key);
  assert.ok(count() > before);
});

test("a channel is known by its address, never by its name: without an address the person chooses", async () => {
  const nameless = { id: "65b000000000000000000009", type: "business", name: "atlas.app", displayName: "Atlas Launch", externalLink: null };
  const channels = [{ ...nameless, service: "instagram" }, { ...nameless, id: "65b00000000000000000000a", service: "youtube", name: "Atlas", externalLink: `https://www.youtube.com/channel/UC${"a".repeat(22)}` }, { ...nameless, id: "65b00000000000000000000b", service: "twitter", name: "someone_else", externalLink: "https://x.com/atlas_hq" }];
  const { app, call, enter } = await bench({ channels }, { connect: false });
  const reply = await enter();
  const [instagram, youtube, x] = reply.services.find(({ id }) => id === "buffer").accounts;
  assert.deepEqual([instagram.handle, instagram.unknown, instagram.name], [nameless.id, true, "Atlas Launch"]);
  assert.deepEqual([youtube.handle, youtube.unknown], [`channel/UC${"a".repeat(22)}`, undefined]);
  assert.deepEqual([x.handle, x.unknown], ["atlas_hq", undefined]);

  const found = await call("GET", "/proposals", { query: { project } });
  assert.deepEqual(found.proposals.map(({ network, handle }) => [network, handle]), [["youtube", youtube.handle], ["x", "atlas_hq"]], "neither a name nor an id is proposed as a handle");
  assert.deepEqual(found.unknown.map(({ network, name, service }) => [network, name, service]), [["instagram", "Atlas Launch", "Buffer"]]);

  // Same name as the channel: not linked, and the row asks.
  await call("POST", "/accounts", { body: { project, items: [{ network: "instagram", handle: "atlas.app" }, { network: "youtube", handle: "Atlas" }, { network: "x", handle: "atlas_hq" }] } });
  await app.schedule("snapshots", { as: "test" });
  const { accounts } = await call("GET", "/accounts", { query: { project } });
  assert.deepEqual(accounts.map(({ links }) => links.buffer), [undefined, undefined, x.id]);
  assert.match(accounts[0].status.note, /Buffer has an account without a handle: choose it/);
  assert.match(accounts[1].status.note, /Buffer has an account without a handle: choose it/);

  // The person's choice is kept, and no longer asked.
  await call("PATCH", `/accounts/${accounts[0].id}`, { body: { project, network: "instagram", handle: "atlas.app", links: { buffer: instagram.id } } });
  assert.deepEqual((await call("GET", "/proposals", { query: { project } })).unknown, []);
});
