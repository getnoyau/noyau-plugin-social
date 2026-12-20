// Social: figures and publishing calendar of each project's social accounts.
import { definePlugin } from "@getnoyau/plugin-sdk";
import { addAccounts, byNetwork, linkAccounts, listAccounts, proposals, removeAccount, updateAccount } from "./lib/accounts.js";
import { readFile } from "./lib/agents.js";
import { audit, auditJob, requestAudit } from "./lib/audit.js";
import { addLogo, readBrand, saveBrand, scanBrand } from "./lib/brand.js";
import { coverage } from "./lib/coverage.js";
import { dashboard } from "./lib/dashboard.js";
import { runInsights } from "./lib/insights.js";
import { addMedia } from "./lib/media.js";
import { NETWORKS, NETWORK_IDS } from "./lib/networks.js";
import { openProject } from "./lib/opening.js";
import { calendar, cancelPost, createPost, deletePost, getPost, movePost, schedulePost, syncCalendar, updatePost } from "./lib/posts.js";
import { profile, profiles, syncProfile, thumbs } from "./lib/profile.js";
import { connect, connections, disconnect } from "./lib/providers/index.js";
import { readStatus, requestRun, runSnapshots } from "./lib/sync.js";
import { addFollow, fillTrends, readNiche, refreshTrends, removeFollow, saveTopics, trends, trendsJob } from "./lib/trends.js";
import { watchPosts } from "./lib/watch.js";

const PREFS = "prefs";

async function accountRows(ctx, project) {
  const [accounts, status] = await Promise.all([listAccounts(ctx, project), readStatus(ctx)]);
  return byNetwork(accounts).map((account) => ({ ...account, label: NETWORKS[account.network].label, status: status.accounts[account.id] || null }));
}

// A service came or went: the accounts already followed are linked to it, then read again.
async function servicesChanged(ctx, reply) {
  await linkAccounts(ctx, reply.services.filter(({ connected }) => connected));
  await requestRun(ctx);
  return reply;
}

// Errors meant for the user keep their status; only their message crosses the worker boundary otherwise.
const answer = (handler) => async (request, ctx) => {
  try { return await handler(request, ctx); }
  catch (error) {
    if (!error.statusCode) throw error;
    return { status: error.statusCode, body: { error: error.message, code: error.code || null } };
  }
};

// Whichever page shows a project first opens it.
const opening = (path, handler) => (path.startsWith("GET ") ? async (request, ctx) => {
  if (request.query?.project) await openProject(ctx, request.query.project);
  return handler(request, ctx);
} : handler);

const routes = {
  "GET /prefs": async (_request, ctx) => ({ project: (await ctx.storage.get(PREFS))?.project || null, networks: NETWORK_IDS.map((id) => ({ id, label: NETWORKS[id].label })) }),
  "PUT /prefs": async ({ body }, ctx) => { await ctx.storage.set(PREFS, { project: String(body?.project || "").slice(0, 80) }); return { ok: true }; },
  "GET /dashboard": ({ query }, ctx) => dashboard(ctx, query),
  "POST /refresh": async (_request, ctx) => { await ctx.storage.set("refreshed", { at: Date.now() }); await requestRun(ctx, { force: true }); return { ok: true }; },

  "GET /accounts": async ({ query }, ctx) => ({ accounts: await accountRows(ctx, query.project) }),
  "POST /accounts": async ({ body }, ctx) => {
    const added = await addAccounts(ctx, body?.project, body?.items);
    await requestRun(ctx);
    return { added: added.length, accounts: await accountRows(ctx, body.project) };
  },
  "PATCH /accounts/:id": async ({ params, body }, ctx) => {
    await updateAccount(ctx, body?.project, params.id, body);
    await requestRun(ctx);
    return { accounts: await accountRows(ctx, body.project) };
  },
  "DELETE /accounts/:id": async ({ params, query }, ctx) => {
    await removeAccount(ctx, query.project, params.id);
    return { accounts: await accountRows(ctx, query.project) };
  },
  "GET /proposals": ({ query }, ctx) => proposals(ctx, query.project, connections(ctx), readFile(ctx, query.project)),

  "GET /calendar": ({ query }, ctx) => calendar(ctx, query),
  "POST /calendar/sync": ({ body }, ctx) => syncCalendar(ctx, body || {}),
  "POST /posts": ({ body }, ctx) => createPost(ctx, body || {}),
  "GET /posts/:id": ({ params, query }, ctx) => getPost(ctx, params.id, query.project),
  "PATCH /posts/:id": ({ params, body }, ctx) => updatePost(ctx, params.id, body || {}),
  "POST /posts/:id/schedule": ({ params, body }, ctx) => schedulePost(ctx, params.id, body || {}),
  "POST /posts/:id/move": ({ params, body }, ctx) => movePost(ctx, params.id, body || {}),
  "POST /posts/:id/cancel": ({ params, body }, ctx) => cancelPost(ctx, params.id, body || {}),
  "DELETE /posts/:id": ({ params, query }, ctx) => deletePost(ctx, params.id, query.project),

  "POST /media": ({ body }, ctx) => addMedia(ctx, body || {}),
  "POST /thumbs": ({ body }, ctx) => thumbs(ctx, body || {}),

  "GET /profiles": ({ query }, ctx) => profiles(ctx, query),
  "GET /profile": ({ query }, ctx) => profile(ctx, query),
  "POST /profile/sync": ({ body }, ctx) => syncProfile(ctx, body || {}),

  "GET /brand": async ({ query }, ctx) => ({ brand: await readBrand(ctx, query.project) }),
  "POST /brand/read": async ({ body }, ctx) => {
    const reply = await scanBrand(ctx, body?.project);
    // Trends opened once follow the same documents; the others wait for their first opening.
    await fillTrends(ctx, body.project, reply.brand.documents, { started: true });
    return reply;
  },
  "PATCH /brand": ({ body }, ctx) => saveBrand(ctx, body?.project, body || {}),
  "POST /brand/logos": ({ body }, ctx) => addLogo(ctx, body?.project, body || {}),

  "GET /audit": ({ query }, ctx) => audit(ctx, query),
  "POST /audit": ({ body }, ctx) => requestAudit(ctx, body || {}),

  "GET /trends": ({ query }, ctx) => trends(ctx, query.project),
  "PUT /trends": ({ body }, ctx) => saveTopics(ctx, body || {}),
  "POST /trends/document": ({ body }, ctx) => readNiche(ctx, body || {}),
  "POST /trends/read": ({ body }, ctx) => refreshTrends(ctx, body || {}),
  "POST /trends/follows": ({ body }, ctx) => addFollow(ctx, body || {}),
  "DELETE /trends/follows/:id": ({ params, query }, ctx) => removeFollow(ctx, query.project, params.id),

  "GET /coverage": ({ query }, ctx) => coverage(ctx, query.project),
  "GET /connections": (_request, ctx) => connections(ctx),
  "PUT /connections/:id": async ({ params, body }, ctx) => servicesChanged(ctx, await connect(ctx, params.id, body?.key)),
  "DELETE /connections/:id": async ({ params }, ctx) => servicesChanged(ctx, await disconnect(ctx, params.id)),
};

export default definePlugin({
  routes: Object.fromEntries(Object.entries(routes).map(([path, handler]) => [path, answer(opening(path, handler))])),
  schedules: { snapshots: (ctx) => runSnapshots(ctx), posts: (ctx) => watchPosts(ctx), insights: (ctx) => runInsights(ctx, [auditJob, trendsJob]) },
});
