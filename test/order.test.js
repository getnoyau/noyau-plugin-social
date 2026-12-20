import assert from "node:assert/strict";
import test from "node:test";
import { arrange, changedTimes, orderOf, shift } from "../ui-src/order.js";

const post = (id, day, more) => ({ id, at: `2026-01-${day}`, status: "scheduled", external: false, unsure: false, targets: [], ...more });
const planned = [post("e", 25), post("d", 24, { external: true }), post("c", 23, { status: "draft" }), post("b", 22), post("a", 21)];

test("a moved post takes the time of its new place and the others shift", () => {
  const order = orderOf(planned);
  assert.deepEqual(order, ["e", "c", "b", "a"]);
  assert.deepEqual(shift(order, "a", "e"), ["a", "e", "c", "b"]);
  assert.deepEqual(shift(order, "e", "b"), ["c", "b", "e", "a"]);
  assert.equal(shift(order, "d", "e"), order, "a post made in Zernio does not move");
  const next = arrange(planned, shift(order, "a", "e"));
  assert.deepEqual(next.map(({ id, at }) => [id, at.slice(-2)]), [["a", "25"], ["d", "24"], ["e", "23"], ["c", "22"], ["b", "21"]]);
  assert.deepEqual(changedTimes(planned, shift(order, "b", "c")).map(({ id, at }) => [id, at.slice(-2)]), [["b", "23"], ["c", "22"]]);
});

test("no order, or one made for other posts, changes nothing", () => {
  assert.deepEqual(arrange(planned, null), planned);
  assert.deepEqual(arrange(planned, ["e", "gone", "b", "a"]), planned);
  assert.deepEqual(changedTimes(planned, null), []);
});
