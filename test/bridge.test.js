import assert from "node:assert/strict";
import test, { mock } from "node:test";

const sent = [];
const listeners = [];
const parent = { postMessage: (message) => sent.push(message) };
globalThis.window = { parent, addEventListener: (type, listener) => listeners.push(listener) };
globalThis.document = { documentElement: { style: { setProperty() {} }, dataset: {} } };
const { noyau, READ_MS, TIMEOUT_TEXT, WRITE_MS } = await import("../ui-src/bridge.js");
const answer = (id, result) => listeners.forEach((listener) => listener({ source: parent, data: { type: "noyau:result", id, result } }));

test("a reply that never comes ends in an error the page can retry, and a late one changes nothing", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const read = noyau.get("/prefs");
    const write = noyau.post("/refresh");
    const upload = noyau.upload({ name: "a.png" });
    let uploaded = false;
    upload.then(() => { uploaded = true; });
    mock.timers.tick(READ_MS);
    await assert.rejects(read, (error) => error.message === TIMEOUT_TEXT && error.status === 504);
    mock.timers.tick(WRITE_MS - READ_MS);
    await assert.rejects(write, { message: TIMEOUT_TEXT });
    answer(sent[0].id, { late: true });
    mock.timers.tick(10 * WRITE_MS);
    await Promise.resolve();
    assert.equal(uploaded, false, "a file being sent waits for as long as it takes");
    answer(sent[2].id, { id: "f" });
    assert.deepEqual(await upload, { id: "f" });
  } finally { mock.timers.reset(); }
});

test("an answer in time is given as it is", async () => {
  const reply = noyau.projects();
  answer(sent.at(-1).id, { projects: [{ id: "p" }] });
  assert.deepEqual(await reply, [{ id: "p" }]);
});
