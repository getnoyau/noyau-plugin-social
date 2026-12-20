import assert from "node:assert/strict";
import test from "node:test";
import { forget, keep, kept, readPage } from "../ui-src/kept.js";

const later = () => { let answer; let fail; const promise = new Promise((resolve, reject) => { answer = resolve; fail = reject; }); return { promise, answer, fail }; };

test("a slow answer never replaces a newer one, and one for a page left is still kept", async () => {
  const [first, second] = [later(), later()];
  const slow = readPage("brand/a", async (show) => { show(await first.promise); });
  const fast = readPage("brand/a", async (show) => { show(await second.promise); });
  second.answer("new");
  assert.deepEqual(await fast, { mine: true, error: "" });
  first.answer("old");
  assert.deepEqual(await slow, { mine: false, error: "" });
  assert.equal(kept("brand/a"), "new");
});

test("a failed reading keeps the page, and a late error comes with what was shown", async () => {
  keep("brand/b", "before");
  assert.deepEqual(await readPage("brand/b", async () => { throw new Error("Down"); }), { mine: true, error: "Down" });
  assert.equal(kept("brand/b"), "before");
  assert.equal((await readPage("brand/b", async (show) => { show((before) => `${before}, after`); return "Partly"; })).error, "Partly");
  assert.equal(kept("brand/b"), "before, after");
});

test("the last filter stands in for a new one, and only the named pages of one project are forgotten", async () => {
  for (const [key, group] of [["calendar/a/1", "calendar/a"], ["calendar/b/1", "calendar/b"]]) await readPage(key, async (show) => { show(key); }, { group });
  assert.equal(kept("calendar/a"), "calendar/a/1");
  forget("a", ["calendar"]);
  assert.equal(kept("calendar/a"), undefined);
  assert.equal(kept("calendar/a/1"), undefined);
  assert.equal(kept("calendar/b/1"), "calendar/b/1");
  assert.equal(kept("brand/a"), "new");
});

test("the number of pages kept is limited, the oldest leave first", () => {
  for (let index = 0; index < 250; index += 1) keep(`many/${index}`, index);
  assert.equal(kept("many/0"), undefined);
  assert.equal(kept("many/249"), 249);
});
