import assert from "node:assert/strict";
import test from "node:test";
import { dayKey, daysOf, move, proposedTime, titleOf, windowOf } from "../ui-src/dates.js";
import { mediaType, textLength, textLimit } from "../ui-src/post-rules.js";

test("a month shows whole weeks from Monday; a week has seven days", () => {
  const december = daysOf("month", "2026-12-20");
  assert.deepEqual([december.length, december[0], december.at(-1)], [35, "2026-11-30", "2027-01-03"]);
  assert.equal(daysOf("month", "2027-02-10").length, 28);
  assert.equal(daysOf("month", "2026-08-10").length, 42);
  assert.deepEqual([daysOf("week", "2026-12-20")[0], daysOf("week", "2026-12-21")[0]], ["2026-12-14", "2026-12-21"]);
  assert.equal(new Set(daysOf("month", "2026-03-29")).size, 42, "no day twice when the clock changes");
});

test("moving by a month or a week", () => {
  assert.equal(move("month", "2027-01-31", 1), "2027-02-01");
  assert.equal(move("month", "2027-01-31", -1), "2026-12-01");
  assert.equal(move("week", "2026-12-28", 1), "2027-01-04");
  assert.equal(titleOf("month", "2026-12-20"), "December 2026");
  assert.equal(titleOf("week", "2026-12-28", daysOf("week", "2026-12-28")), "Dec 28 – Jan 3, 2027");
  assert.equal(titleOf("week", "2026-12-21", daysOf("week", "2026-12-21")), "Dec 21 – 27, 2026");
  const { from, to } = windowOf(daysOf("week", "2026-12-21"));
  assert.ok(Math.abs(Date.parse(to) - Date.parse(from) - 7 * 86_400_000) <= 3_600_000);
});

test("the proposed time is never in the past", () => {
  const now = new Date("2026-12-20T15:50");
  assert.equal(proposedTime("2026-12-22", now).getHours(), 10);
  assert.deepEqual([dayKey(proposedTime("2026-12-20", now)), proposedTime("2026-12-20", now).getHours()], ["2026-12-20", 17]);
  assert.equal(dayKey(proposedTime("2026-12-20", new Date("2026-12-20T23:50"))), "2026-12-21");
});

test("text length follows each network", () => {
  assert.equal(textLength("x", "See https://example.com/a/very/long/address/that/goes/on"), 27);
  assert.equal(textLength("x", "ok 👍"), 5);
  assert.equal(textLength("instagram", "ok 👍"), 4);
  assert.deepEqual([textLimit("telegram", true), textLimit("telegram", false)], [1024, 4096]);
  assert.deepEqual(["https://a.com/b.MP4?x=1", "https://a.com/b.gif", "https://a.com/b", "nope"].map(mediaType), ["video", "gif", "image", "image"]);
});

test("list: the days of the month only, paged by month", () => {
  const list = daysOf("list", "2027-02-10");
  assert.deepEqual([list.length, list[0], list.at(-1)], [28, "2027-02-01", "2027-02-28"]);
  assert.deepEqual([move("list", "2027-01-31", 1), move("list", "2027-01-31", -1)], ["2027-02-01", "2026-12-01"]);
  assert.equal(titleOf("list", "2027-02-10", list), "February 2027");
});
