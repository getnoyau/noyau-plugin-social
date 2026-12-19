// Social: figures and publishing calendar of each project's social accounts.
import { definePlugin } from "@getnoyau/plugin-sdk";
import { addAccounts, fail, listAccounts, proposals, publicZernioAccount, removeAccount, updateAccount } from "./lib/accounts.js";
import { dashboard } from "./lib/dashboard.js";
import { NETWORKS, NETWORK_IDS } from "./lib/networks.js";
import { calendar, cancelPost, createPost, deletePost, schedulePost, syncCalendar, updatePost } from "./lib/posts.js";
import { readStatus, requestRun, runSnapshots, ZERNIO_KEY } from "./lib/sync.js";
import { zernio } from "./lib/zernio.js";

const PREFS = "prefs";

// Accounts connected to Zernio on the supported networks; the error, if any, is returned as text.
async function zernioAccounts(ctx) {
  const key = await ctx.accountSecrets.get(ZERNIO_KEY);
  if (!key) return { connected: false, accounts: [], error: null };
  try {
    const client = zernio(ctx, key);
    const [accounts, profiles] = await Promise.all([client.accounts(), client.profiles()]);
    const names = new Map(profiles.map(({ id, name }) => [id, name]));
    return { connected: true, accounts: accounts.map((item) => publicZernioAccount({ ...item, profile: item.profile || { name: names.get(item.profileId) } })).filter(({ network }) => network), error: null };
  } catch (error) { return { connected: true, accounts: [], error: error.message }; }
}

async function accountRows(ctx, project) {
  const [accounts, status] = await Promise.all([listAccounts(ctx, project), readStatus(ctx)]);
  return accounts.map((account) => ({ ...account, label: NETWORKS[account.network].label, status: status.accounts[account.id] || null }));
}

// Errors meant for the user keep their status; only their message crosses the worker boundary otherwise.
const answer = (handler) => async (request, ctx) => {
  try { return await handler(request, ctx); }
  catch (error) {
    if (!error.statusCode) throw error;
    return { status: error.statusCode, body: { error: error.message, code: error.code || null } };
  }
};

const routes = {
  "GET /prefs": async (_request, ctx) => ({ project: (await ctx.storage.get(PREFS))?.project || null, networks: NETWORK_IDS.map((id) => ({ id, label: NETWORKS[id].label })) }),
  "PUT /prefs": async ({ body }, ctx) => { await ctx.storage.set(PREFS, { project: String(body?.project || "").slice(0, 80) }); return { ok: true }; },
  "GET /dashboard": ({ query }, ctx) => dashboard(ctx, query),
  "POST /refresh": async (_request, ctx) => { await requestRun(ctx, { force: true }); return { ok: true }; },

  "GET /accounts": async ({ query }, ctx) => ({ accounts: await accountRows(ctx, query.project) }),
  "POST /accounts": async ({ body }, ctx) => {
    const added = await addAccounts(ctx, body?.project, body?.items);
    await requestRun(ctx);
    return { added: added.length, accounts: await accountRows(ctx, body.project) };
  },
  "PATCH /accounts/:id": async ({ params, body }, ctx) => {
    await updateAccount(ctx, body?.project, params.id, { network: body.network, handle: body.handle, zernioId: body.zernioId ?? null });
    await requestRun(ctx);
    return { accounts: await accountRows(ctx, body.project) };
  },
  "DELETE /accounts/:id": async ({ params, query }, ctx) => {
    await removeAccount(ctx, query.project, params.id);
    return { accounts: await accountRows(ctx, query.project) };
  },
  "GET /proposals": ({ query }, ctx) => proposals(ctx, query.project, zernioAccounts(ctx)),

  "GET /calendar": ({ query }, ctx) => calendar(ctx, query),
  "POST /calendar/sync": ({ body }, ctx) => syncCalendar(ctx, body || {}),
  "POST /posts": ({ body }, ctx) => createPost(ctx, body || {}),
  "PATCH /posts/:id": ({ params, body }, ctx) => updatePost(ctx, params.id, body || {}),
  "POST /posts/:id/schedule": ({ params, body }, ctx) => schedulePost(ctx, params.id, body || {}),
  "POST /posts/:id/cancel": ({ params, body }, ctx) => cancelPost(ctx, params.id, body || {}),
  "DELETE /posts/:id": ({ params, query }, ctx) => deletePost(ctx, params.id, query.project),

  // The key goes in and never comes back: the page only learns whether one is saved.
  "GET /zernio": (_request, ctx) => zernioAccounts(ctx),
  "PUT /zernio": async ({ body }, ctx) => {
    const key = String(body?.key || "").trim();
    if (!/^[\x21-\x7e]{8,500}$/.test(key)) throw fail("Paste the whole API key.");
    await zernio(ctx, key).profiles();
    await ctx.accountSecrets.set(ZERNIO_KEY, key);
    return zernioAccounts(ctx);
  },
  "DELETE /zernio": async (_request, ctx) => { await ctx.accountSecrets.delete(ZERNIO_KEY); return { connected: false, accounts: [], error: null }; },
};

export default definePlugin({
  routes: Object.fromEntries(Object.entries(routes).map(([path, handler]) => [path, answer(handler)])),
  schedules: { snapshots: (ctx) => runSnapshots(ctx) },
});
