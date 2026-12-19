import assert from "node:assert/strict";
import test from "node:test";
import { ago, axisCount, axisPercent, count, signed } from "../ui-src/format.js";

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
