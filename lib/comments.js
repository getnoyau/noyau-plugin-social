// Core Useful comments bridge for the Social plugin.
// All data, limits, senders and guards stay owned by Noyau core (permission projects:comments).
import { listAccounts } from "./accounts.js";
import { fail } from "./errors.js";
import { ALL_HOSTS, decoded, parseProfile } from "./networks.js";

const COMMENT_NETWORK_IDS = ["youtube", "threads", "instagram", "facebook", "tiktok", "x", "linkedin", "reddit"];
const COMMENT_LINK_HOSTS = [...new Set([...ALL_HOSTS, "reddit.com"])];
const SOURCE_RANK = { api: 3, social: 2, folder: 1 };

function commentsApi(ctx) {
  return ctx.noyau?.comments || null;
}

function needProject(projectId) {
  const id = String(projectId || "").trim();
  if (!id) throw fail("Choose a project first.");
  return id;
}

function cleanHandle(network, value) {
  let text = decoded(String(value || "").trim()).replace(/^@/, "");
  if (network === "reddit") text = text.replace(/^u\//i, "");
  return text.slice(0, 100);
}

function parseCommentLink(url) {
  const parsed = parseProfile(url);
  if (parsed && COMMENT_NETWORK_IDS.includes(parsed.network)) return parsed;
  try {
    const u = new URL(/^https?:\/\//i.test(String(url || "")) ? String(url) : `https://${String(url || "")}`);
    const host = u.hostname.toLowerCase();
    if (host === "reddit.com" || host.endsWith(".reddit.com")) {
      const parts = u.pathname.split("/").filter(Boolean);
      if (parts.length === 2 && (parts[0] === "u" || parts[0] === "user") && /^[\w-]{3,20}$/.test(parts[1])) {
        return { network: "reddit", handle: parts[1] };
      }
    }
  } catch { /* ignore invalid links */ }
  return null;
}

export function mergeCommentAccountOptions({ senders = {}, socialAccounts = [], folderLinks = [] } = {}) {
  const buckets = Object.fromEntries(COMMENT_NETWORK_IDS.map((id) => [id, new Map()]));
  const add = (network, rawHandle, source, verified, detail = "") => {
    if (!Object.hasOwn(buckets, network)) return;
    const handle = cleanHandle(network, rawHandle);
    const key = handle.toLowerCase();
    if (!key) return;
    const existing = buckets[network].get(key);
    if (!existing || SOURCE_RANK[source] > SOURCE_RANK[existing.source]) {
      buckets[network].set(key, { handle, source, verified: Boolean(verified), detail: String(detail || "").slice(0, 120) });
    }
  };

  for (const id of COMMENT_NETWORK_IDS) {
    const sender = senders?.[id];
    if (sender?.connected && sender.handle) add(id, sender.handle, "api", true, sender.title || "");
  }
  for (const account of Array.isArray(socialAccounts) ? socialAccounts : []) {
    if (account?.network && account?.handle) add(String(account.network).toLowerCase(), account.handle, "social", false, "Social");
  }
  for (const link of Array.isArray(folderLinks) ? folderLinks : []) {
    const parsed = parseCommentLink(link?.url);
    if (parsed) add(parsed.network, parsed.handle, "folder", false, link?.file || "");
  }

  return Object.fromEntries(
    COMMENT_NETWORK_IDS.map((id) => [
      id,
      [...buckets[id].values()].sort((a, b) => SOURCE_RANK[b.source] - SOURCE_RANK[a.source] || a.handle.localeCompare(b.handle)),
    ]),
  );
}

export async function commentsView(ctx, projectId) {
  const id = needProject(projectId);
  const api = commentsApi(ctx);
  if (!api?.view) return { available: false, reason: "Update Noyau to use the Comments tab in Social." };
  const [view, log, socialAccounts, linkResult] = await Promise.all([
    api.view({ projectId: id }),
    api.log({ projectId: id, offset: 0, limit: 100 }),
    ctx.storage?.get ? listAccounts(ctx, id).catch(() => []) : Promise.resolve([]),
    ctx.noyau?.projects?.links
      ? ctx.noyau.projects.links({ projectId: id, hosts: COMMENT_LINK_HOSTS }).catch(() => ({ links: [] }))
      : Promise.resolve({ links: [] }),
  ]);
  const accountOptions = mergeCommentAccountOptions({
    senders: view?.senders || {},
    socialAccounts,
    folderLinks: linkResult?.links || [],
  });
  return { available: true, ...view, accountOptions, log: log?.items || [], logTotal: log?.total || 0 };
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
