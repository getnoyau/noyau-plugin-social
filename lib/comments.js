// Core Useful comments bridge for the Social plugin.
// All data, limits, senders and guards stay owned by Noyau core (permission projects:comments).
import { fail } from "./errors.js";

function commentsApi(ctx) {
  return ctx.noyau?.comments || null;
}

function needProject(projectId) {
  const id = String(projectId || "").trim();
  if (!id) throw fail("Choose a project first.");
  return id;
}

export async function commentsView(ctx, projectId) {
  const id = needProject(projectId);
  const api = commentsApi(ctx);
  if (!api?.view) return { available: false, reason: "Update Noyau to use the Comments tab in Social." };
  const [view, log] = await Promise.all([
    api.view({ projectId: id }),
    api.log({ projectId: id, offset: 0, limit: 100 }),
  ]);
  return { available: true, ...view, log: log?.items || [], logTotal: log?.total || 0 };
}

export async function commentsLog(ctx, projectId, { offset = 0, limit = 50 } = {}) {
  const id = needProject(projectId);
  const api = commentsApi(ctx);
  if (!api?.log) return { total: 0, items: [] };
  return api.log({ projectId: id, offset: Number(offset) || 0, limit: Number(limit) || 50 });
}

export async function updateCommentNetwork(ctx, projectId, network, body = {}) {
  const id = needProject(projectId);
  const api = commentsApi(ctx);
  if (!api?.setNetwork) throw fail("Comments control requires a newer Noyau version.", 501);
  // Consent and risk confirmation stay in Noyau core: never forward them from the plugin.
  const { project: _ignored, confirmRisk: _risk, confirmConsent: _consent, confirmOwnConsent: _ownConsent, ...settings } = body || {};
  await api.setNetwork({ projectId: id, network, ...settings });
  return commentsView(ctx, id);
}

export async function resumeCommentNetwork(ctx, projectId, network) {
  const id = needProject(projectId);
  const api = commentsApi(ctx);
  if (!api?.resumeNetwork) throw fail("Comments control requires a newer Noyau version.", 501);
  await api.resumeNetwork({ projectId: id, network });
  return commentsView(ctx, id);
}

export async function setCommentsPaused(ctx, projectId, paused) {
  const id = needProject(projectId);
  const api = commentsApi(ctx);
  if (!api?.setPaused) throw fail("Pause control requires a newer Noyau version.", 501);
  await api.setPaused({ projectId: id, paused: paused === true });
  return commentsView(ctx, id);
}

export async function editCommentCard(ctx, projectId, cardId, text) {
  const id = needProject(projectId);
  const api = commentsApi(ctx);
  if (!api?.editCard) throw fail("Comments control requires a newer Noyau version.", 501);
  await api.editCard({ projectId: id, cardId, text: String(text ?? "") });
  return commentsView(ctx, id);
}

export async function openCommentCard(ctx, projectId, cardId) {
  const id = needProject(projectId);
  const api = commentsApi(ctx);
  if (!api?.openCard) throw fail("Comments control requires a newer Noyau version.", 501);
  await api.openCard({ projectId: id, cardId });
  return commentsView(ctx, id);
}

export async function sendCommentCard(ctx, projectId, cardId) {
  const id = needProject(projectId);
  const api = commentsApi(ctx);
  if (!api?.sendCard) throw fail("Comments control requires a newer Noyau version.", 501);
  await api.sendCard({ projectId: id, cardId });
  return commentsView(ctx, id);
}

export async function settleCommentCard(ctx, projectId, cardId, outcome) {
  const id = needProject(projectId);
  const api = commentsApi(ctx);
  if (!api?.settleCard) throw fail("Comments control requires a newer Noyau version.", 501);
  await api.settleCard({ projectId: id, cardId, outcome: String(outcome || "") });
  return commentsView(ctx, id);
}

export async function skipCommentCard(ctx, projectId, cardId) {
  const id = needProject(projectId);
  const api = commentsApi(ctx);
  if (!api?.skipCard) throw fail("Comments control requires a newer Noyau version.", 501);
  await api.skipCard({ projectId: id, cardId });
  return commentsView(ctx, id);
}
