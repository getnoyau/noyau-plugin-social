import assert from "node:assert/strict";
import test from "node:test";
import { leftToSave } from "../ui-src/comment-save.js";

const saved = { isOn: false, mode: "copy", dailyMax: 2, ownAnswersOn: false, ownMode: "copy", ownDailyMax: 20, ownModes: ["copy", "tap", "auto"] };
const left = (network, draft) => {
  const before = { ...saved, ...network };
  return leftToSave(before, { isOn: before.isOn, dailyMax: String(before.dailyMax), ownAnswersOn: before.ownAnswersOn, ownDailyMax: String(before.ownDailyMax), ...draft });
};

test("automatic comments switched off while automatic answers are allowed: the switch-off is still to save", () => {
  assert.deepEqual(left({ isOn: true, mode: "browserAuto", ownMode: "auto" }, { isOn: false, ownAnswersOn: true }), { isOn: false });
});

test("answers switched off while automatic comments are allowed: the switch-off is still to save", () => {
  assert.deepEqual(left({ mode: "browserAuto", ownAnswersOn: true, ownMode: "auto" }, { isOn: true, ownAnswersOn: false }), { ownAnswersOn: false });
});

test("a new number for comments sent by hand is still to save, and so is one for answers", () => {
  assert.deepEqual(left({ isOn: true, ownMode: "auto" }, { dailyMax: "7", ownAnswersOn: true }), { isOn: true, dailyMax: 7 });
  assert.deepEqual(left({ mode: "browserAuto", ownAnswersOn: true, ownMode: "tap" }, { isOn: true, ownDailyMax: "30" }), { ownAnswersOn: true, ownDailyMax: 30 });
});

test("a kind the window showed is never sent again: its number may have changed there", () => {
  assert.equal(left({ mode: "browserAuto", ownMode: "auto" }, { isOn: true, dailyMax: "9", ownAnswersOn: true, ownDailyMax: "60" }), null);
  assert.equal(left({ isOn: true, mode: "browserAuto", dailyMax: 9, ownMode: "auto" }, { dailyMax: "4", ownAnswersOn: true }), null, "an automatic number lowered here is in the window too");
  assert.equal(left({ isOn: true, ownMode: "auto" }, { ownAnswersOn: true }), null, "nothing else changed");
});

test("a network without own-post answers never sends them", () => {
  assert.equal(left({ mode: "browserAuto", ownModes: [] }, { isOn: true }), null);
});
