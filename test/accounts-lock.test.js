// Two changes of a project's accounts at the same time: the later one never writes back what it read before the other.
import assert from "node:assert/strict";
import test from "node:test";
import { addAccounts, linkAccounts, listAccounts, removeAccount, updateAccount } from "../lib/accounts.js";

const PROJECT = "project-atlas1-abcdef";
const ZERNIO = [{ id: "zernio", accounts: [{ id: "z-1", network: "instagram", handle: "atlas.app" }] }];
const settle = async () => { for (let turn = 0; turn < 20; turn += 1) await new Promise(setImmediate); };

// `hold(key)`: the next reading of this key is done, and its answer waits for `release`.
async function bench() {
  const saved = new Map();
  let held = null;
  const storage = {
    get: async (key) => {
      const value = structuredClone(saved.get(key));
      if (held?.key === key) { const { reached, released } = held; held = null; reached(); await released; }
      return value;
    },
    set: async (key, value) => { saved.set(key, structuredClone(value)); }, delete: async (key) => { saved.delete(key); }, list: async () => [...saved.keys()],
  };
  const hold = (key) => { let reached; let release; const arrived = new Promise((resolve) => { reached = resolve; }); held = { key, reached, released: new Promise((resolve) => { release = resolve; }) }; return { arrived, release }; };
  const ctx = { storage, profile: { id: "alex" }, accountSecrets: { get: async () => null } };
  const [instagram, x] = await addAccounts(ctx, PROJECT, [{ network: "instagram", handle: "atlas.app" }, { network: "x", handle: "atlas_hq" }]);
  const during = async (key, first, second) => {
    const { arrived, release } = hold(key);
    const running = first();
    await arrived;
    const other = second();
    await settle();
    release();
    await Promise.all([running, other]);
    return (await listAccounts(ctx, PROJECT)).map(({ network, handle, links }) => [network, handle, links.zernio || null]);
  };
  return { ctx, instagram, x, during };
}
const addTikTok = (ctx) => addAccounts(ctx, PROJECT, [{ network: "tiktok", handle: "atlas.video" }]);

test("linking in the background: an account removed meanwhile does not come back", async () => {
  const { ctx, x, during } = await bench();
  assert.deepEqual(await during("uses", () => linkAccounts(ctx, ZERNIO), () => removeAccount(ctx, PROJECT, x.id)), [["instagram", "atlas.app", "z-1"]]);
});

test("linking in the background: an account added meanwhile stays", async () => {
  const { ctx, during } = await bench();
  assert.deepEqual(await during("uses", () => linkAccounts(ctx, ZERNIO), () => addTikTok(ctx)), [["instagram", "atlas.app", "z-1"], ["x", "atlas_hq", null], ["tiktok", "atlas.video", null]]);
});

test("an account edited or removed while another is added: both changes stay", async () => {
  const edited = await bench();
  assert.deepEqual(await edited.during("uses", () => updateAccount(edited.ctx, PROJECT, edited.x.id, { network: "x", handle: "atlas_new" }), () => addTikTok(edited.ctx)), [["instagram", "atlas.app", null], ["x", "atlas_new", null], ["tiktok", "atlas.video", null]]);
  const removed = await bench();
  assert.deepEqual(await removed.during(`project.${PROJECT}`, () => removeAccount(removed.ctx, PROJECT, removed.x.id), () => addTikTok(removed.ctx)), [["instagram", "atlas.app", null], ["tiktok", "atlas.video", null]]);
});
