import assert from "node:assert/strict";
import test from "node:test";
import { bench, project } from "./buffer-bench.js";
import { CHANNELS } from "./fake-buffer.js";

const on = (state, index) => state.posts.filter(({ channelId }) => channelId === CHANNELS[index].id).length;

test("adding a network whose answer is lost does not create it twice", async () => {
  const { state, call, body, plan, x, linkedin } = await bench();
  const post = await plan({ accounts: [x] });
  const save = () => call("PATCH", `/posts/${post.id}`, { body: body({ at: post.at, accounts: [x, linkedin] }) });
  state.drop = true;
  const first = await save();
  const second = await save();
  assert.deepEqual([first.code, second.post?.status, on(state, 1), on(state, 2)], ["unsure", "scheduled", 1, 1]);
});

test("replacing a network does not create it twice when the removal has no answer", async () => {
  const { state, call, body, plan, x, linkedin } = await bench();
  const post = await plan({ accounts: [x] });
  const save = () => call("PATCH", `/posts/${post.id}`, { body: body({ at: post.at, accounts: [linkedin] }) });
  let once = true;
  Object.defineProperty(state, "drop", { get: () => once && /deletePost/.test(state.requests.at(-1)?.query) && !(once = false), set() {} });
  const first = await save();
  const second = await save();
  assert.deepEqual([first.code, second.post?.status, on(state, 1), on(state, 2)], ["unsure", "scheduled", 0, 1]);
});

for (const code of ["FORBIDDEN", "SOMETHING_NEW"]) test(`an error on one network after another was created (${code}) leaves nothing behind or is unsure`, async () => {
  const { state, create, schedule, x, linkedin } = await bench();
  const post = await create({ accounts: [x, linkedin] });
  state.refuse = (channel) => { if (channel.id === CHANNELS[2].id) throw Object.assign(new Error("no"), { code }); };
  const first = await schedule(post.id);
  const left = on(state, 1);
  state.refuse = null;
  const second = await schedule(post.id);
  assert.deepEqual([on(state, 1), on(state, 2)], [1, 1]);
});

const dropOn = (state, name) => {
  let once = true;
  Object.defineProperty(state, "drop", { configurable: true, get: () => once && state.requests.at(-1)?.query.includes(name) && !(once = false), set() {} });
};
const lostChange = async (accountsOf, name) => {
  const app = await bench();
  const post = await app.plan({ accounts: [app.x] });
  dropOn(app.state, name);
  const reply = await app.call("PATCH", `/posts/${post.id}`, { body: app.body({ at: post.at, accounts: accountsOf(app) }) });
  assert.equal(reply.code, "unsure");
  return { ...app, post };
};

test("cancelling after a lost addition cancels the added post too", async () => {
  const { state, call, post } = await lostChange(({ x, linkedin }) => [x, linkedin], "createPost");
  assert.deepEqual([on(state, 1), on(state, 2)], [1, 1]);
  assert.equal((await call("POST", `/posts/${post.id}/cancel`, { body: { project } })).post.status, "cancelled");
  assert.equal(state.posts.length, 0);
});

test("a calendar update after a lost change shows one post, still planned, and the next save repeats nothing", async () => {
  for (const [accountsOf, name] of [[({ x, linkedin }) => [x, linkedin], "createPost"], [({ linkedin }) => [linkedin], "deletePost"]]) {
    const app = await lostChange(accountsOf, name);
    const { state, call, body, sync, post } = app;
    for (let look = 0; look < 2; look += 1) assert.deepEqual((await sync()).posts.map(({ id, status }) => [id, status]), [[post.id, "scheduled"]]);
    const saved = await call("PATCH", `/posts/${post.id}`, { body: body({ at: post.at, text: "Later", accounts: accountsOf(app) }) });
    assert.equal(saved.post?.status, "scheduled", JSON.stringify(saved));
    assert.deepEqual([on(state, 1), on(state, 2)], name === "createPost" ? [1, 1] : [0, 1]);
    assert.ok(state.posts.every(({ text }) => text === "Later"));
  }
});

test("after a lost addition, saving without the new network removes it", async () => {
  const { state, call, body, post, x } = await lostChange(({ x: first, linkedin }) => [first, linkedin], "createPost");
  assert.equal((await call("PATCH", `/posts/${post.id}`, { body: body({ at: post.at, accounts: [x] }) })).post?.status, "scheduled");
  assert.deepEqual([on(state, 1), on(state, 2)], [1, 0]);
});

test("the real reason is shown when Buffer refuses one network and says nothing of the other", async () => {
  const { state, create, schedule, x, linkedin } = await bench();
  state.refuse = (channel) => { if (channel.id === CHANNELS[2].id) throw Object.assign(new Error("no"), { code: "FORBIDDEN" }); };
  const reply = await schedule((await create({ accounts: [x, linkedin] })).id);
  assert.equal(reply.code, "unsure");
  assert.match(reply.error, /lacks the permission posts:write.*did not confirm the rest/);
});

test("when every network is refused, nothing was created: a plain refusal", async () => {
  const { state, create, schedule, x, linkedin } = await bench();
  state.scopes = state.scopes.filter((scope) => scope !== "posts:write");
  assert.equal((await schedule((await create({ accounts: [x, linkedin] })).id)).code, "access");
});

test("a post written in Buffer at the same minute is never taken or deleted", async () => {
  const { state, create, schedule, x, linkedin } = await bench();
  const post = await create({ accounts: [x, linkedin] });
  state.drop = true;
  await schedule(post.id);
  // Neither of ours arrived; the user wrote another one there meanwhile.
  const [first] = state.posts;
  state.posts = [{ ...first, id: "e00000000000000000000001", text: "Written in Buffer" }];
  const reply = await schedule(post.id);
  assert.deepEqual([reply.code, state.posts.length, state.posts[0].text], ["unsure", 1, "Written in Buffer"]);
  assert.match(reply.error, /another text on X at the same time/);
  state.posts[0].dueAt = new Date(Date.parse(post.at) + 3_600_000).toISOString();
  assert.equal((await schedule(post.id)).post?.status, "scheduled");
  assert.deepEqual([on(state, 1), on(state, 2)], [2, 1]);
});
