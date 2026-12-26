import assert from "node:assert/strict";
import test from "node:test";
import { ACTIONS, buttonsOf, lastRoundText, momentText, ownNote, reasonOf, setupOf, sortNetworks, wayOf } from "../ui-src/comment-setup.js";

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
  assert.equal(ownNote({ ...ready, kinds: { own: { state: "todo", code: "apiMissing" } } }), "Answers: not available yet");
  assert.equal(ownNote({ ...ready, kinds: { own: { state: "todo", code: "apiExpired" } } }), "Answers: permission expired");
  assert.equal(ownNote({ ...ready, kinds: { own: { state: "manual", code: "byHand" } } }), "");
  assert.equal(ownNote({ state: "todo", code: "apiMissing", kind: "own", kinds: { own: { state: "todo", code: "apiMissing" } } }), "", "answers alone already speak for the network");
  assert.equal(ownNote({ ...ready, kinds: { own: { state: "todo", code: "linksUnread" } } }), "Answers: needs Noyau for Chrome");
  assert.equal(ownNote({ ...ready, kinds: { own: { state: "todo", code: "ownPostsUnread" } } }), "Answers: own posts could not be read");
  assert.equal(ownNote({ state: "off" }), "");
});

test("the button of the answers asks for answers, also when comments on others' posts are ready", () => {
  const { main, own } = buttonsOf({ state: "ready", kind: "others", kinds: { others: { state: "ready" }, own: { state: "todo", code: "apiMissing", action: "useComputer" } } });
  assert.deepEqual(own.change, { ownMode: "browserAuto", ownAnswersOn: true });
  assert.deepEqual(main.change, { mode: "browserAuto", isOn: true });
  assert.deepEqual(buttonsOf({ kind: "own" }).main.change, { ownMode: "browserAuto", ownAnswersOn: true }, "answers alone");
});

test("the way used now is said with its reason, and an older Noyau that does not say it adds nothing", () => {
  assert.equal(wayOf({ chromeWay: "screen", screenState: "on" }).title, "Used now: Computer control");
  assert.deepEqual(wayOf({ chromeWay: "extension", screenState: "projectOff" }), { title: "Used now: Noyau for Chrome", note: "Computer control is turned off for this project." });
  assert.equal(wayOf({ chromeWay: null, screenState: "undecided" }).title, "Computer control is not decided yet");
  assert.equal(wayOf({ chromeWay: null, screenState: "off" }).title, "Chrome is not connected");
  assert.deepEqual([wayOf({ chromeWay: "extension" }), wayOf({ screenState: "toString" }), wayOf()], [null, null, null]);
  const undecided = { state: "todo", code: "screenUndecided", action: "allowScreen" };
  assert.deepEqual([reasonOf(undecided), ACTIONS[undecided.action]], ["Computer control not decided yet", "Allow computer control"]);
});

test("a network where Noyau changes account by itself says so on its line", () => {
  assert.equal(reasonOf({ state: "ready", code: "switches" }), "Noyau switches account");
});
