import assert from "node:assert/strict";
import test from "node:test";
import { openCard, publishNote, waitNote, writtenAnswer } from "../ui-src/comment-open.js";
import { ACTIONS, buttonsOf, lacksComputer, lastRoundText, momentText, ownNote, reasonOf, secondStepOf, sentenceOf, setupOf, sortNetworks } from "../ui-src/comment-setup.js";

test("networks: account and on, then account only, then none, keeping Noyau's order inside each group", () => {
  const rows = [{ id: "youtube" }, { id: "threads", handle: "a" }, { id: "instagram", handle: "a", isOn: true }, { id: "x", handle: "a", ownAnswersOn: true }, { id: "tiktok" }, { id: "facebook" }];
  const sorted = sortNetworks(rows, { tiktok: [{ handle: "found" }] });
  assert.deepEqual(sorted.map(({ id }) => id), ["instagram", "x", "threads", "tiktok", "youtube", "facebook"]);
  assert.deepEqual(sorted.map((row) => row.hasAccount), [true, true, true, true, false, false]);
});

test("an older Noyau says nothing about the setup: never shown as ready", () => {
  assert.equal(setupOf({ isOn: true }).state, "unknown");
  assert.equal(setupOf({ isOn: false }).state, "off");
  assert.equal(setupOf({ isOn: true, blocked: { code: "refusedPause" } }).action, "resume");
});

test("the time of the next round follows the reader's time zone, the day included", () => {
  const next = Date.parse("2026-12-26T23:30:00Z");
  const now = Date.parse("2026-12-26T20:00:00Z");
  const text = (timeZone) => momentText(next, { now, timeZone, locale: "en-GB" });
  assert.equal(text("Europe/London"), "today at 23:30");
  assert.equal(text("Europe/Paris"), "tomorrow at 00:30");
  assert.equal(text("America/New_York"), "today at 18:30");
  assert.match(momentText(Date.parse("2026-12-30T08:00:00Z"), { now, timeZone: "Europe/Paris", locale: "en-GB" }), /^Wed,? 30 Dec at 09:00$/);
});

test("the last round in words", () => {
  assert.equal(lastRoundText({ found: 7, proposed: 0, sent: 0 }), "7 posts found, none suitable");
  assert.equal(lastRoundText({ found: 1, proposed: 1, sent: 0 }), "1 post found, 1 comment prepared");
  assert.equal(lastRoundText({ found: 9, proposed: 3, sent: 1 }), "9 posts found, 1 sent, 2 comments prepared");
  assert.equal(lastRoundText({ found: 0, proposed: 0, sent: 0 }), "no post found");
  assert.equal(lastRoundText({ found: 3, isInterrupted: true }), "stopped before its end");
});

test("answers with something of their own to say come second, and never replace the state of the comments", () => {
  const ready = { state: "ready", code: "signedIn", kind: "others" };
  assert.equal(ownNote({ ...ready, kinds: { own: { state: "todo", code: "apiMissing" } } }), "Answers: official API not connected");
  assert.equal(ownNote({ ...ready, kinds: { own: { state: "todo", code: "apiExpired" } } }), "Answers: permission expired");
  assert.equal(ownNote({ ...ready, kinds: { own: { state: "todo", code: "answersNeedHelper" } } }), "Answers: needs the next helper app");
  assert.equal(ownNote({ ...ready, kinds: { own: { state: "todo", code: "answersComing" } } }), "Answers: coming on this computer");
  assert.equal(ownNote({ ...ready, kinds: { own: { state: "manual", code: "byHand" } } }), "");
  assert.equal(ownNote({ state: "todo", code: "apiMissing", kind: "own", kinds: { own: { state: "todo", code: "apiMissing" } } }), "", "answers alone already speak for the network");
  assert.equal(ownNote({ state: "off" }), "");
});

test("the button of the answers asks for answers, also when comments on others' posts are ready", () => {
  const { main, own } = buttonsOf({ state: "ready", kind: "others", kinds: { others: { state: "ready" }, own: { state: "todo", code: "apiMissing", action: "useComputer" } } });
  assert.deepEqual(own.change, { ownMode: "browserAuto", ownAnswersOn: true });
  assert.deepEqual(main.change, { mode: "browserAuto", isOn: true });
  assert.deepEqual(buttonsOf({ kind: "own" }).main.change, { ownMode: "browserAuto", ownAnswersOn: true }, "answers alone");
});

const MODES = ["copy", "browser", "browserAuto"];
const onComputer = (setup) => ({ id: "instagram", isOn: true, mode: "browserAuto", modes: MODES, ownModes: ["copy", "tap", "auto"], setup: { state: "todo", kind: "others", kinds: {}, ...setup } });

test("each piece the computer misses has its own words, never Chrome, and leads to its setting", () => {
  const codes = ["screenHelper", "screenPermission", "screenOff", "screenNotAllowed"];
  for (const code of codes) {
    const setup = setupOf(onComputer({ code, action: "check", step: "computer", alsoAction: "chrome" }));
    assert.equal(setup.action, "computer", code);
    assert.equal(ACTIONS[setup.action], "Set up computer control");
    assert.ok(reasonOf(setup), code);
    assert.equal(lacksComputer(setup), true, code);
    assert.doesNotMatch(reasonOf(setup), /chrome/i, code);
    assert.equal(secondStepOf(setup), "chrome", "Noyau for Chrome comes second");
  }
  assert.doesNotMatch(sentenceOf({ code: "screenHelper", message: "Install it, or run noyau screen-helper install." }), /noyau screen-helper/);
  assert.equal(sentenceOf({ code: "screenOff", message: "Off." }), "Off.");
  assert.equal(new Set(codes.map((code) => reasonOf({ code }))).size, codes.length);
  const cannot = setupOf(onComputer({ code: "screenUnavailable", action: "check", step: null, alsoAction: "chrome" }));
  assert.deepEqual([cannot.action, secondStepOf(cannot)], [null, "chrome"], "no button to a setting that cannot help");
});

test("by hand or on the API, the computer is offered where the network has it, also by an older Noyau", () => {
  const x = { id: "x", isOn: true, mode: "copy", modes: MODES, ownMode: "copy", ownModes: ["copy"], setup: { state: "manual", code: "byHand", action: null, kind: "others", kinds: {} } };
  assert.equal(setupOf(x).action, "useComputer");
  assert.equal(setupOf({ ...x, setup: { ...x.setup, action: "useComputer" } }).action, "useComputer");
  assert.equal(setupOf({ ...x, modes: ["copy"] }).action, null);
  assert.equal(setupOf({ ...x, setup: { ...x.setup, state: "paused", code: "paused" } }).action, null, "not while paused");
  assert.equal(setupOf({ ...x, mode: "browserAuto", setup: { ...x.setup, state: "ready", code: "signedIn" } }).action, null, "there already");
  const repair = setupOf({ ...x, mode: "auto", setup: { state: "todo", code: "apiExpired", action: "connect", alsoAction: "useComputer", kind: "others", kinds: {} } });
  assert.deepEqual([repair.action, secondStepOf(repair)], ["connect", "useComputer"]);
});

test("answers never offer a way the server refuses", () => {
  const own = { state: "todo", code: "apiMissing", action: "useComputer" };
  assert.equal(setupOf(onComputer({ state: "ready", code: "signedIn", action: null, kinds: { own } })).kinds.own.action, "byHand");
  assert.equal(setupOf({ ...onComputer({ ...own, kind: "own" }), isOn: false }).action, "byHand");
  assert.equal(setupOf({ ...onComputer({ kinds: { own } }), ownModes: MODES }).kinds.own.action, "useComputer", "the day Noyau accepts it");
});

test("X opens the answer already written, to the right post; the other networks say to paste it", () => {
  const card = { network: "x", url: "https://x.com/atlas_hq/status/1234567890123456789", text: "50% faster & calmer #ci" };
  assert.equal(writtenAnswer(card), "https://x.com/intent/tweet?in_reply_to=1234567890123456789&text=50%25%20faster%20%26%20calmer%20%23ci");
  // Under the project's own post the answer goes to the comment, never to the post.
  assert.match(writtenAnswer({ ...card, kind: "ownAnswer", parentCommentId: "9876543210987654321" }), /in_reply_to=9876543210987654321&/);
  for (const other of [{ kind: "ownAnswer", parentCommentId: "c1" }, { url: "https://x.com/atlas_hq" }, { url: "https://evil.example/a/status/1" }, { network: "threads" }]) assert.equal(writtenAnswer({ ...card, ...other }), null);
  assert.match(publishNote(card, { account: "@atlas_hq" }), /already written.*@atlas_hq, then press Post/);
  assert.match(publishNote({ network: "threads" }, { account: "@atlas", keys: " with Cmd+V" }), /Paste it with Cmd\+V, as @atlas/);
});

test("a prepared comment is counted before the site opens, and comes back to ready when it does not open", async () => {
  const run = async (open) => {
    const calls = [];
    const step = (name) => async (...args) => { calls.push([name, ...args]); };
    const failure = await openCard({ id: "c1", status: "ready", network: "threads", url: "https://www.threads.com/@a/post/b" }, { mark: step("mark"), open: async (url) => { calls.push(["open", url]); return open(); }, settle: step("settle") }).catch((error) => error.message);
    return [failure, calls.map(([name]) => name), calls.at(-1)];
  };
  assert.deepEqual((await run(() => ({ opened: true }))).slice(0, 2), [undefined, ["mark", "open"]]);
  assert.deepEqual(await run(() => { throw new Error("Link refused."); }), ["Link refused.", ["mark", "open", "settle"], ["settle", "c1", "notSent"]]);
  assert.deepEqual((await run(() => ({ opened: false })))[1], ["mark", "open", "settle"]);
});

test("a grey button says until when and why, also with a Noyau that only gives the time", () => {
  const options = { now: Date.parse("2027-01-01T16:30:00Z"), timeZone: "Europe/Paris", locale: "en-GB" };
  const until = Date.parse("2027-01-01T16:56:00Z");
  assert.equal(waitNote({ code: "wait", until, reason: "spacing" }, "X", options), "Available at 17:56. Noyau leaves 30 minutes between two comments on X so the account does not look like spam.");
  assert.match(waitNote({ code: "wait", until: until + 86_400_000, reason: "daily" }, "X", options), /^Available tomorrow at 17:56\. The daily number you chose for X/);
  assert.match(waitNote({ code: "wait", until }, "X", options), /^Available at 17:56\. Noyau spaces the comments on X/);
  assert.match(waitNote({ code: "paused", until: null }, "X", options), /^Comments are paused/);
});
