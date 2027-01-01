// Social: figures and publishing calendar of each project's social accounts.
import { definePlugin } from "@getnoyau/plugin-sdk";
import { addAccounts, byNetwork, confirmLink, linkAccounts, listAccounts, projectKey, proposals, removeAccount, updateAccount } from "./lib/accounts.js";
import { commentsLog, commentsView, editCommentCard, openCommentCard, resumeCommentNetwork, sendCommentCard, setCommentsPaused, settleCommentCard, skipCommentCard, updateCommentNetwork } from "./lib/comments.js";
import { readFile } from "./lib/agents.js";
import { audit, auditJob, requestAudit } from "./lib/audit.js";
import { designBibleImage, readDesignBible } from "./lib/design-bible.js";
import { addLogo, logoFile, readBrand, saveBrand, scanBrand } from "./lib/brand.js";
import { connect, connectedIds, disconnect, rename, use } from "./lib/connections.js";
import { coverage } from "./lib/coverage.js";
import { dashboard } from "./lib/dashboard.js";
import { runInsights } from "./lib/insights.js";
import { addMedia, addProjectFile, projectFiles, projectFileThumb } from "./lib/media.js";
import { NETWORKS, NETWORK_IDS, byHand } from "./lib/networks.js";
import { enterFigures, entered } from "./lib/manual.js";
import { openProject } from "./lib/opening.js";
import { calendar, cancelPost, createPost, deletePost, getPost, keepLeft, movePost, schedulePost, syncCalendar, updatePost } from "./lib/posts.js";
import { profile, profiles, syncProfile, thumbs } from "./lib/profile.js";
import { services } from "./lib/services.js";
import { readStatus, requestRun, runSnapshots } from "./lib/sync.js";
import { draftIdea, runScout, saveNiche, scout, scoutJob, setAuto, setEngine } from "./lib/scout.js";
import { addFollow, fillTrends, readNiche, refreshTrends, removeFollow, saveTopics, trends, trendsJob } from "./lib/trends.js";
import { voiceAccounts, voiceFigures, voicePlanned } from "./lib/voice.js";
import { applyChange, planChange } from "./lib/changes.js";
import { dismissVaultHint, vaultHints } from "./lib/vault-hints.js";
import { watchPosts } from "./lib/watch.js";

const PREFS = "prefs";

async function accountRows(ctx, project) {
  const [accounts, status] = await Promise.all([listAccounts(ctx, project), readStatus(ctx)]);
  // `byHand`: why nothing reads this account, and `entered`, what the person typed for it.
  return Promise.all(byNetwork(accounts).map(async (account) => {
    const reason = byHand(account.network);
    return { ...account, label: NETWORKS[account.network].label, status: status.accounts[account.id] || null, ...(reason ? { byHand: reason, entered: await entered(ctx, account) } : {}) };
  }));
}

// A connection came or went, or a project chose another: the accounts already followed are linked to it, then read again.
async function servicesChanged(ctx, project) {
  const reply = await services(ctx, project);
  await linkAccounts(ctx, reply.services.filter(({ connected }) => connected).map(({ connection, accounts }) => ({ id: connection.id, accounts })));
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
// Not the check of the keys, which is asked every few seconds.
const opening = (path, handler) => (path.startsWith("GET ") && path !== "GET /connected" ? async (request, ctx) => {
  if (request.query?.project) await openProject(ctx, request.query.project);
  return handler(request, ctx);
} : handler);

const routes = {
  "GET /prefs": async (_request, ctx) => ({ project: (await ctx.storage.get(PREFS))?.project || null, networks: NETWORK_IDS.map((id) => ({ id, label: NETWORKS[id].label })) }),
  "PUT /prefs": async ({ body }, ctx) => { await ctx.storage.set(PREFS, { project: String(body?.project || "").slice(0, 80) }); return { ok: true }; },
  "GET /dashboard": ({ query }, ctx) => dashboard(ctx, query),
  "GET /voice/figures": ({ query }, ctx) => voiceFigures(ctx, query),
  "GET /voice/planned": ({ query }, ctx) => voicePlanned(ctx, query),
  "GET /voice/accounts": ({ query }, ctx) => voiceAccounts(ctx, query),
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
  "PUT /accounts/:id/figures": async ({ params, body }, ctx) => {
    await enterFigures(ctx, body?.project, params.id, body || {});
    await requestRun(ctx);
    return { accounts: await accountRows(ctx, body.project) };
  },
  "POST /accounts/:id/confirm-link": async ({ params, body }, ctx) => {
    await confirmLink(ctx, body?.project, params.id, body);
    return { accounts: await accountRows(ctx, body.project) };
  },
  "DELETE /accounts/:id": async ({ params, query }, ctx) => {
    await removeAccount(ctx, query.project, params.id);
    return { accounts: await accountRows(ctx, query.project) };
  },
  "GET /proposals": ({ query }, ctx) => proposals(ctx, query.project, services(ctx, query.project), readFile(ctx, query.project)),

  // Called by Noyau alone: an agent asks to add or remove accounts, and the person accepts on a card (contributes.changes).
  "POST /changes/accounts/plan": ({ body }, ctx) => planChange(ctx, body || {}),
  "POST /changes/accounts": async ({ body }, ctx) => {
    const reply = await applyChange(ctx, body || {});
    // The accounts are saved: a run that cannot start now is the next one's.
    if (!reply.status) await requestRun(ctx).catch(() => {});
    return reply;
  },

  "GET /vault-hints": ({ query }, ctx) => vaultHints(ctx, query.project),
  "PUT /vault-hints": ({ body }, ctx) => dismissVaultHint(ctx, body || {}),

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
  // POST: a file name can hold what Noyau refuses in the address of a request.
  "POST /project-files": ({ body }, ctx) => projectFiles(ctx, body || {}),
  "POST /project-files/thumb": ({ body }, ctx) => projectFileThumb(ctx, body || {}),
  "POST /project-files/choose": ({ body }, ctx) => addProjectFile(ctx, body || {}),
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
  "GET /brand/logo-file": ({ query }, ctx) => logoFile(ctx, query.project, query.id),

  "GET /design-bible": async ({ query }, ctx) => ({ bible: await readDesignBible(ctx, query.project) }),
  // A POST: Noyau refuses "../" anywhere in the address of a request, and that is how a document cites its images.
  "POST /design-bible/image": ({ body }, ctx) => designBibleImage(ctx, body || {}),

  "GET /audit": ({ query }, ctx) => audit(ctx, query),
  "POST /audit": ({ body }, ctx) => requestAudit(ctx, body || {}),

  "GET /trends": ({ query }, ctx) => trends(ctx, query.project),
  "GET /scout": ({ query }, ctx) => scout(ctx, query.project),
  "POST /scout/run": ({ body }, ctx) => runScout(ctx, body || {}),
  "PUT /scout/niche": ({ body }, ctx) => saveNiche(ctx, body || {}),
  "PUT /scout/auto": ({ body }, ctx) => setAuto(ctx, body || {}),
  "PUT /scout/engine": ({ body }, ctx) => setEngine(ctx, body || {}),
  "POST /scout/draft": ({ body }, ctx) => draftIdea(ctx, body || {}),
  "PUT /trends": ({ body }, ctx) => saveTopics(ctx, body || {}),
  "POST /trends/document": ({ body }, ctx) => readNiche(ctx, body || {}),
  "POST /trends/read": ({ body }, ctx) => refreshTrends(ctx, body || {}),
  "POST /trends/follows": ({ body }, ctx) => addFollow(ctx, body || {}),
  "DELETE /trends/follows/:id": ({ params, query }, ctx) => removeFollow(ctx, query.project, params.id),

  "GET /coverage": ({ query }, ctx) => coverage(ctx, query.project),
  // `:id` is a service, whose first connection is meant, or one of its connections.
  "GET /connections": ({ query }, ctx) => services(ctx, query.project),
  // Only which keys are there, read from this machine: the page asks often, to show a key that Noyau or an agent has just saved.
  "GET /connected": async ({ query }, ctx) => { projectKey(query.project); return { connected: await connectedIds(ctx, query.project) }; },
  "PUT /connections/:id": async ({ params, body }, ctx) => { await connect(ctx, params.id, body || {}); return servicesChanged(ctx, body.project); },
  "PATCH /connections/:id": async ({ params, body }, ctx) => { await rename(ctx, params.id, body?.name); return services(ctx, body.project); },
  "DELETE /connections/:id": async ({ params, query }, ctx) => { await keepLeft(ctx, params.id, await disconnect(ctx, params.id)); return servicesChanged(ctx, query.project); },
  "PUT /connections/:id/use": async ({ params, body }, ctx) => { await use(ctx, params.id, body || {}); return servicesChanged(ctx, body.project); },

  "GET /comments": ({ query }, ctx) => commentsView(ctx, query.project),
  "GET /comments/log": ({ query }, ctx) => commentsLog(ctx, query.project, query),
  "PUT /comments/networks/:network": ({ params, body }, ctx) => updateCommentNetwork(ctx, body?.project, params.network, body || {}),
  "POST /comments/networks/:network/resume": ({ params, body }, ctx) => resumeCommentNetwork(ctx, body?.project, params.network),
  "POST /comments/pause": ({ body }, ctx) => setCommentsPaused(ctx, body?.project, body?.paused === true),
  "PATCH /comments/cards/:card": ({ params, body }, ctx) => editCommentCard(ctx, body?.project, params.card, body?.text),
  "POST /comments/cards/:card/open": ({ params, body }, ctx) => openCommentCard(ctx, body?.project, params.card, { anyway: body?.anyway === true }),
  "POST /comments/cards/:card/send": ({ params, body }, ctx) => sendCommentCard(ctx, body?.project, params.card),
  "POST /comments/cards/:card/outcome": ({ params, body }, ctx) => settleCommentCard(ctx, body?.project, params.card, body?.outcome),
  "POST /comments/cards/:card/skip": ({ params, body }, ctx) => skipCommentCard(ctx, body?.project, params.card),
};

export default definePlugin({
  routes: Object.fromEntries(Object.entries(routes).map(([path, handler]) => [path, answer(opening(path, handler))])),
  schedules: { snapshots: (ctx) => runSnapshots(ctx), posts: (ctx) => watchPosts(ctx), insights: (ctx) => runInsights(ctx, [auditJob, trendsJob, scoutJob]) },
});
