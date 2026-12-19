import assert from "node:assert/strict";
import test from "node:test";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";

test("greet counts per account and uses the greeting setting", async () => {
  const bench = testPlugin(plugin, { settings: { greeting: "Hi" } });
  assert.deepEqual(await bench.tool("greet", { name: "Sam" }), { message: "Hi Sam!", total: 1 });
  assert.equal((await bench.tool("greet", { name: "Ada" })).total, 2);
  assert.equal((await bench.tool("greet", { name: "Sam" }, { as: "other" })).total, 1);
  assert.deepEqual((await bench.route("GET", "/count")).body, { count: 2 });
  await bench.action("reset");
  assert.deepEqual((await bench.route("GET", "/count")).body, { count: 0 });
});

test("offline notes reject empty text and detect conflicts", async () => {
  const bench = testPlugin(plugin);
  const [created] = await bench.push("notes", [{ id: 1, type: "put", recordId: "n1", data: { text: "Buy milk" } }]);
  assert.equal(created.status, "ok");
  const [stale] = await bench.push("notes", [{ id: 2, type: "put", recordId: "n1", baseRev: 0, data: { text: "Buy bread" } }]);
  assert.equal(stale.status, "conflict");
  assert.equal((await bench.push("notes", [{ id: 3, type: "put", recordId: "n2", data: { text: " " } }]))[0].status, "invalid");
  assert.deepEqual((await bench.pull("notes")).map((note) => note.text), ["Buy milk"]);
});
