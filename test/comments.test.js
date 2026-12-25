import assert from "node:assert/strict";
import test from "node:test";
import { commentsView, editCommentCard, openCommentCard, sendCommentCard, setCommentsPaused, settleCommentCard, skipCommentCard, updateCommentNetwork } from "../lib/comments.js";

function makeFakeCtx(initial = {}) {
  const state = {
    runStatus: "active",
    networks: [
      { id: "youtube", label: "YouTube", isOn: true, handle: "acme", mode: "tap", dailyMax: 2, highestDailyMax: 3, sentTodayComments: 1, ownModes: ["copy", "tap", "auto"], ownAnswersOn: true, ownMode: "auto", ownDailyMax: 20, ownHighestDailyMax: 50, sentTodayOwn: 2 },
      { id: "instagram", label: "Instagram", isOn: true, handle: "acme_ig", mode: "copy", dailyMax: 2, highestDailyMax: 3, sentTodayComments: 0, ownModes: ["copy", "tap", "auto"], ownAnswersOn: false, ownMode: "copy", ownDailyMax: 20, ownHighestDailyMax: 50, sentTodayOwn: 0 },
    ],
    queue: [
      { id: "cc_000000000001", network: "youtube", account: "acme", mode: "tap", status: "ready", author: "creator", title: "CI caching", url: "https://www.youtube.com/watch?v=v1", reason: "Good match", text: "Splitting caches per worktree helped us." },
      { id: "cc_000000000002", network: "instagram", account: "acme_ig", mode: "copy", status: "ready", author: "creator2", title: "Reel", url: "https://www.instagram.com/reel/r1/", reason: "Good match", text: "Keeping each task small made reviews faster." },
    ],
    log: [
      { id: "cc_000000000000", network: "youtube", account: "acme", mode: "auto", status: "sent", title: "Earlier video", url: "https://www.youtube.com/watch?v=v0", text: "Earlier useful comment.", decidedAt: Date.now() - 60_000, decidedBy: "Noyau (automatic)" },
    ],
    ...initial,
  };
  const calls = [];
  const ctx = {
    noyau: {
      comments: {
        view: async ({ projectId }) => { calls.push(["view", projectId]); return { runStatus: state.runStatus, networks: state.networks, queue: state.queue }; },
        log: async ({ projectId }) => { calls.push(["log", projectId]); return { total: state.log.length, items: state.log }; },
        setNetwork: async ({ projectId, network, ...body }) => {
          calls.push(["setNetwork", projectId, network, body]);
          const net = state.networks.find((n) => n.id === network);
          Object.assign(net, body);
          return state;
        },
        setPaused: async ({ projectId, paused }) => {
          calls.push(["setPaused", projectId, paused]);
          state.runStatus = paused ? "paused" : "active";
          return state;
        },
        editCard: async ({ projectId, cardId, text }) => {
          calls.push(["editCard", projectId, cardId, text]);
          state.queue.find((c) => c.id === cardId).text = text;
          return state;
        },
        openCard: async ({ projectId, cardId }) => {
          calls.push(["openCard", projectId, cardId]);
          state.queue.find((c) => c.id === cardId).status = "opened";
          return state;
        },
        sendCard: async ({ projectId, cardId }) => {
          calls.push(["sendCard", projectId, cardId]);
          const idx = state.queue.findIndex((c) => c.id === cardId);
          const [card] = state.queue.splice(idx, 1);
          state.log.unshift({ ...card, status: "sent", decidedAt: Date.now(), decidedBy: "Owner" });
          return state;
        },
        settleCard: async ({ projectId, cardId, outcome }) => {
          calls.push(["settleCard", projectId, cardId, outcome]);
          const idx = state.queue.findIndex((c) => c.id === cardId);
          const [card] = state.queue.splice(idx, 1);
          state.log.unshift({ ...card, status: outcome, decidedAt: Date.now(), decidedBy: "Owner" });
          return state;
        },
        skipCard: async ({ projectId, cardId }) => {
          calls.push(["skipCard", projectId, cardId]);
          const idx = state.queue.findIndex((c) => c.id === cardId);
          const [card] = state.queue.splice(idx, 1);
          state.log.unshift({ ...card, status: "skipped", decidedAt: Date.now(), decidedBy: "Owner" });
          return state;
        },
      },
    },
  };
  return { ctx, calls, state };
}

test("comments bridge returns graceful unavailable notice on older Noyau hosts", async () => {
  const res = await commentsView({ noyau: {} }, "project-a-111111");
  assert.equal(res.available, false);
});

test("comments bridge reads view + log, updates quotas, toggles pause, edits, opens, sends, settles and skips cards", async () => {
  const { ctx, calls } = makeFakeCtx();
  const initial = await commentsView(ctx, "project-a-111111");
  assert.equal(initial.available, true);
  assert.equal(initial.queue.length, 2);
  assert.equal(initial.log.length, 1);

  const updated = await updateCommentNetwork(ctx, "project-a-111111", "youtube", { dailyMax: 3, ownDailyMax: 30, project: "project-a-111111" });
  assert.equal(updated.networks[0].dailyMax, 3);
  assert.equal(updated.networks[0].ownDailyMax, 30);

  const paused = await setCommentsPaused(ctx, "project-a-111111", true);
  assert.equal(paused.runStatus, "paused");

  const edited = await editCommentCard(ctx, "project-a-111111", "cc_000000000001", "Updated useful comment text.");
  assert.equal(edited.queue[0].text, "Updated useful comment text.");

  const sent = await sendCommentCard(ctx, "project-a-111111", "cc_000000000001");
  assert.equal(sent.queue.length, 1);
  assert.equal(sent.log[0].status, "sent");

  const opened = await openCommentCard(ctx, "project-a-111111", "cc_000000000002");
  assert.equal(opened.queue[0].status, "opened");

  const settled = await settleCommentCard(ctx, "project-a-111111", "cc_000000000002", "sent");
  assert.equal(settled.queue.length, 0);

  // Skip test
  const skipFixture = makeFakeCtx();
  const skipped = await skipCommentCard(skipFixture.ctx, "project-a-111111", "cc_000000000002");
  assert.equal(skipped.log[0].status, "skipped");
  assert.ok(calls.length > 0);
});
