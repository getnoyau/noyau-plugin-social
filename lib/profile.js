// Preview of an Instagram, Facebook or TikTok profile: the posts already there, and the planned ones that will come above them.
import { createHash } from "node:crypto";
import { gridKey, historyKey, listAccounts } from "./accounts.js";
import { clientOf, connectedIds } from "./connections.js";
import { fail } from "./errors.js";
import { missingOf } from "./missing.js";
import { abilities, plannedFor, publicAccount, publicPost, readPublishers, storedMedia } from "./posts.js";
import { publishing } from "./publishing.js";
import { nameOf, serving } from "./providers/index.js";
import { snapshots } from "./stats.js";
import { readThumbs, thumbId, thumbOf } from "./thumbs.js";

export const PROFILE_NETWORKS = ["instagram", "facebook", "tiktok"];
const POSTS = 30;
const AHEAD_MS = 366 * 86_400_000;
const TEXT_MAX = 300;
const https = (value) => (/^https:\/\//.test(value || "") ? value : null);

const readPost = ({ id, text, at, url, picture, kind }) => ({
  id: `p${createHash("sha256").update(String(id)).digest("hex").slice(0, 20)}`,
  text: String(text || "").slice(0, TEXT_MAX), at: at || null, url: https(url), picture: https(picture), kind: ["video", "album"].includes(kind) ? kind : "image",
});

async function accountOf(ctx, project, id) {
  const account = (await listAccounts(ctx, project)).find((item) => item.id === id && PROFILE_NETWORKS.includes(item.network));
  if (!account) throw fail("Choose an Instagram, Facebook or TikTok account.", 404);
  return account;
}

// A grid read for another account of the same service is not this one's.
async function gridOf(ctx, account) {
  const grid = await ctx.storage.get(gridKey(account.id));
  return grid && (!grid.service || grid.link === account.links[grid.service]) ? grid : null;
}

async function figures(ctx, account, connected) {
  const days = snapshots(await ctx.storage.get(historyKey(account.id)) || {}, serving(account, "stats", connected) || account.prefer.stats);
  const last = (name) => days.findLast((day) => day[name])?.[name].value ?? null;
  return { followers: last("followers"), posts: last("posts") };
}

async function view(ctx, project, account, grid, error = null) {
  const now = new Date().toISOString();
  const connected = await connectedIds(ctx, project);
  const service = serving(account, "posts", connected);
  const own = await plannedFor(ctx, project, account, now);
  const held = new Set(own.filter(({ remoteId }) => remoteId).map(({ provider, remoteId }) => `${provider}-${remoteId}`));
  const planned = [...own, ...(grid?.external || []).filter(({ at, id }) => at > now && !held.has(id))].sort((a, b) => b.at.localeCompare(a.at));
  return {
    account: { id: account.id, network: account.network, handle: account.handle, linked: Boolean(service), service: service && nameOf(service), missing: service ? null : missingOf(account, "posts", connected), name: grid?.name || null, avatar: grid?.avatar ? thumbId(grid.avatar) : null, ...await figures(ctx, account, connected) },
    current: (grid?.posts || []).map(({ picture, ...post }) => ({ ...post, thumb: picture ? thumbId(picture) : null })),
    planned: planned.map((post) => {
      const [first] = post.media;
      return { ...publicPost(post), thumb: thumbOf(first), kind: first?.type === "video" ? "video" : post.media.length > 1 ? "album" : "image" };
    }),
    readAt: grid?.at || null, ...abilities(await publishing(ctx, project)), error,
  };
}

export async function profiles(ctx, { project }) {
  const publishers = await publishing(ctx, project);
  const own = await listAccounts(ctx, project);
  const accounts = own.map((account) => publicAccount(account, publishers));
  // The page opens on a profile that has posts to show.
  const shown = await Promise.all(own.map(async (account, index) => (PROFILE_NETWORKS.includes(account.network) ? { ...accounts[index], posts: (await gridOf(ctx, account))?.posts.length || 0 } : null)));
  return {
    accounts: shown.filter(Boolean),
    // The editor of a planned post offers every account of the project.
    all: accounts,
  };
}

export async function profile(ctx, { project, account: id }) {
  const account = await accountOf(ctx, project, id);
  return view(ctx, project, account, await gridOf(ctx, account));
}

function message({ code, statusCode, message: text }, service) {
  if (code === "access") return `Your ${nameOf(service)} plan or key does not give access to this account's posts.`;
  return statusCode ? text.replace(" The next update will try again.", "") : "The posts of this profile could not be read. Try again.";
}

// Reads the profile and the planned posts again. What was read before stays when a service does not answer.
export async function syncProfile(ctx, { project, account: id } = {}) {
  const account = await accountOf(ctx, project, id);
  const saved = await gridOf(ctx, account);
  const service = serving(account, "posts", await connectedIds(ctx, project));
  // Posts read through another service are replaced, never mixed.
  const before = !service || saved?.service === service ? saved : null;
  const link = account.links[service];
  const client = service ? await clientOf(ctx, service) : null;
  const now = Date.now();
  const window = { from: new Date(now).toISOString(), to: new Date(now + AHEAD_MS).toISOString() };
  const [posts, info, planned] = await Promise.allSettled([client?.posts(link, POSTS) ?? [], client?.profile(link) ?? {}, readPublishers(ctx, project, { ...window, has: ({ at }) => at >= window.from && at < window.to })]);
  const grid = {
    service: service || before?.service || null, link: link || before?.link || null, at: before?.at || null, name: before?.name || null, avatar: before?.avatar || null, posts: before?.posts || [], external: before?.external || [],
    ...(client && posts.status === "fulfilled" ? { at: now, posts: posts.value.map(readPost).filter(({ at }) => at).sort((a, b) => b.at.localeCompare(a.at)) } : {}),
    ...(client && info.status === "fulfilled" ? { name: info.value.name || null, avatar: https(info.value.avatar) } : {}),
    ...(planned.status === "fulfilled" && !planned.value.error ? { external: planned.value.external.filter(({ targets, status, provider }) => ["scheduled", "approval", "publishing"].includes(status) && targets.some((target) => target.link && target.link === account.links[provider])) } : {}),
  };
  await ctx.storage.set(gridKey(account.id), grid);
  const failure = posts.status === "rejected" ? message(posts.reason, service) : planned.status === "rejected" ? message(planned.reason, service) : planned.value.error;
  return view(ctx, project, account, grid, failure);
}

const grids = async (ctx) => Promise.all((await ctx.storage.list()).filter((key) => key.startsWith("grid.")).map((key) => ctx.storage.get(key)));
const pictures = (grid) => [grid.avatar, ...grid.posts.map(({ picture }) => picture)].filter(Boolean);

export async function thumbs(ctx, { project, ids } = {}) {
  const sources = new Map();
  const add = (url) => { if (url) sources.set(thumbId(url), url); };
  for (const account of await listAccounts(ctx, project)) {
    const grid = await gridOf(ctx, account);
    if (grid) { pictures(grid).forEach(add); grid.external.flatMap(({ media }) => media).forEach(({ url }) => add(url)); }
  }
  for (const item of await storedMedia(ctx, project)) if (item.type !== "video") add(item.url);
  return { thumbs: await readThumbs(ctx, ids, sources) };
}

export async function usedThumbs(ctx) {
  const media = [...await storedMedia(ctx), ...(await grids(ctx)).flatMap((grid) => grid.external.flatMap((post) => post.media))];
  return new Set([...media.map(thumbOf), ...(await grids(ctx)).flatMap(pictures).map(thumbId)].filter(Boolean));
}
