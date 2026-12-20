// A plugin connected to the fake Buffer, with three accounts in one project.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { testPlugin } from "@getnoyau/plugin-sdk";
import plugin from "../server.js";
import { bufferState, BUFFER_KEY, CHANNELS, fetchBuffer } from "./fake-buffer.js";

const { permissions } = JSON.parse(readFileSync(new URL("../noyau-plugin.json", import.meta.url)));
export const project = "project-abc-0a1b2c";
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const inMs = (ms) => new Date(Date.now() + ms).toISOString();
const period = () => ({ from: inMs(-20 * DAY), to: inMs(20 * DAY) });
const FILES = [
  { id: "photo", name: "beach é.jpg", type: "image/jpeg", size: 2_000_000 },
  { id: "video", name: "clip.mp4", type: "video/mp4", size: 60_000_000 },
  { id: "huge", name: "film.mp4", type: "video/mp4", size: 100_000_001 },
];
const ITEMS = [{ network: "instagram", handle: "atlas.app", links: { buffer: CHANNELS[0].id } }, { network: "x", handle: "atlas_hq", links: { buffer: CHANNELS[1].id } }, { network: "linkedin", handle: "atlas", links: { buffer: CHANNELS[2].id } }];

export async function bench(more = {}, { connect = true } = {}) {
  const state = bufferState(more);
  const notices = [];
  const app = testPlugin(plugin, {
    permissions, accountSchedules: ["snapshots", "posts", "insights"], files: FILES, fetch: (url, init) => fetchBuffer(url, init, state, FILES), web: async () => ({ status: 200, text: "" }),
    thumbnail: async () => { throw new Error("no image"); },
    noyau: { notify: (notice) => { notices.push(notice); return { sent: true }; }, projects: { links: () => ({ links: [], truncated: false }) } },
  });
  const call = async (method, path, options) => { const { status, body } = await app.route(method, path, options); return status === 200 ? body : { status, ...body }; };
  const enter = (key = BUFFER_KEY) => call("PUT", "/connections/buffer", { body: { key } });
  if (!connect) return { app, state, call, enter };
  await enter();
  const { accounts } = await call("POST", "/accounts", { body: { project, items: ITEMS } });
  const [instagram, x, linkedin] = accounts.map(({ id }) => id);
  const body = (change) => ({ project, text: "Hello", accounts: [x], media: [], at: inMs(2 * DAY), timezone: "Europe/Paris", ...change });
  const create = async (change) => (await call("POST", "/posts", { body: body(change) })).post;
  const schedule = (id) => call("POST", `/posts/${id}/schedule`, { body: { project } });
  const plan = async (change) => { const reply = await schedule((await create(change)).id); assert.equal(reply.post?.status, "scheduled", JSON.stringify(reply)); return reply.post; };
  const sync = () => call("POST", "/calendar/sync", { body: { project, ...period() } });
  const asked = () => state.requests.splice(0).length;
  asked();
  return { app, state, call, enter, body, create, schedule, plan, sync, asked, notices, instagram, x, linkedin };
}
