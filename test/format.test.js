import assert from "node:assert/strict";
import test from "node:test";
import { ago, axisCount, axisPercent, count, directionOf, followersChange, rateChange, signed } from "../ui-src/format.js";

test("axis labels of neighbouring steps never read the same", () => {
  for (const [start, step] of [[1660, 50], [12_000, 250], [98_000, 1000], [1_200_000, 25_000], [8_900_000, 500_000]]) {
    const labels = [0, 1, 2, 3].map((index) => axisCount(start + index * step, step));
    assert.equal(new Set(labels).size, 4, labels.join());
  }
  assert.deepEqual([0, 0.025, 0.05].map((value) => axisPercent(value, 0.025)), ["0.0%", "2.5%", "5.0%"]);
  assert.deepEqual([0, 0.02, 0.1].map((value) => axisPercent(value, 0.02)), ["0%", "2%", "10%"]);
  assert.equal(axisPercent(0.005, 0.005), "0.5%");
});

test("numbers and ages", () => {
  assert.equal(count(999_999), "999,999");
  assert.equal(count(1_234_567), "1.23M");
  assert.equal(signed("5", -5), "−5");
  assert.deepEqual([0, 5 * 60_000, 3 * 3_600_000, 72 * 3_600_000].map((age) => ago(0, age)), ["just now", "5 min ago", "3 h ago", "3 days ago"]);
});

test("a change that rounds to zero has no sign, colour or arrow", () => {
  for (const value of [-0.0001, 0.0001, 0]) {
    const text = rateChange({ value, percent: value * 10 });
    assert.deepEqual([text, directionOf(text)], ["0.0 pt", "flat"]);
  }
  assert.deepEqual([-0.0004, 0.0004].map((ratio) => signed(`${Math.abs(ratio * 100).toFixed(1)}%`, ratio)), ["0.0%", "0.0%"]);
  assert.deepEqual([rateChange({ value: -0.004, percent: -0.1 }), rateChange({ value: 0.004, percent: null })], ["−0.4 pt (−10%)", "+0.4 pt"]);
  assert.equal(followersChange({ value: 0, percent: 0 }), "0 (0.0%)");
  // A few followers lost is a real loss, however small its share.
  const lost = followersChange({ value: -5, percent: -0.0001 });
  assert.deepEqual([lost, directionOf(lost)], ["−5 (0.0%)", "down"]);
});
