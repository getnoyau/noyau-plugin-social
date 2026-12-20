import assert from "node:assert/strict";
import test from "node:test";
import { bench, HOUR, inMs, MINUTE, project } from "./buffer-bench.js";
import { CHANNELS, publishDue } from "./fake-buffer.js";

// Two posts a day, and the pages open half of the day, read again every quarter of an hour.
for (const headers of [false, true]) test(`a month of use stays under the free limit of one channel, ${headers ? "with" : "without"} Buffer's headers`, async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 2, 1, 6) });
  const { app, state, call, plan, sync, x } = await bench({ channels: [CHANNELS[1]], headers });
  for (let quarter = 0; quarter < 30 * 96; quarter += 1) {
    const hour = (quarter / 4) % 24;
    publishDue(state);
    await app.schedule("posts", { as: "test" });
    if (quarter % 24 === 0) { await app.schedule("snapshots", { as: "test" }); await app.schedule("insights", { as: "test" }); }
    if (hour === 2 || hour === 3) await plan({ accounts: [x], at: inMs(5 * HOUR + 7 * MINUTE) });
    if (hour < 12) { await sync(); await call("GET", "/connections"); await call("GET", "/proposals", { query: { project } }); }
    t.mock.timers.tick(15 * MINUTE);
  }
  t.diagnostic(`${state.requests.length} requests`);
  assert.equal(state.posts.filter(({ status }) => status === "sent").length, 60);
  assert.ok(state.requests.length < 1000, `${state.requests.length} requests`);
  const times = state.requests.map(({ at }) => at);
  assert.ok(times.every((at, index) => (times[index + 149] ?? Infinity) >= at + 15 * MINUTE), "never 150 requests in 15 minutes");
});
