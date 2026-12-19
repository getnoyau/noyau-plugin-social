// Social accounts of each project, kept in the Noyau account's own plugin storage.
import { randomUUID } from "node:crypto";
import { ALL_HOSTS, NETWORKS, NETWORK_IDS, networkOfZernio, parseProfile, readHandle, sameHandle } from "./networks.js";

const PROJECT = /^project-[a-z0-9]+-[a-f0-9]{6}$/;
const ACCOUNTS_MAX = 50;
const ZERNIO_ID = /^[\w-]{1,64}$/;
export const fail = (message, statusCode = 400, code) => Object.assign(new Error(message), { statusCode, code });
export const historyKey = (id) => `history.${id}`;

export function projectKey(id) {
  if (!PROJECT.test(String(id || ""))) throw fail("Choose a project first.");
  return `project.${id}`;
}

export const listAccounts = async (ctx, project) => (await ctx.storage.get(projectKey(project)))?.accounts || [];

export async function allAccounts(ctx) {
  const keys = (await ctx.storage.list()).filter((key) => key.startsWith("project."));
  return (await Promise.all(keys.map((key) => ctx.storage.get(key)))).flatMap((item) => item?.accounts || []);
}

function readAccount({ network, handle, zernioId = null } = {}) {
  if (!NETWORK_IDS.includes(network)) throw fail("Choose a network.");
  const name = readHandle(network, handle);
  if (!name) throw fail(`Enter a valid ${NETWORKS[network].label} handle or profile link.`, 400, "handle");
  if (zernioId !== null && !ZERNIO_ID.test(String(zernioId))) throw fail("Unknown Zernio account.");
  return { network, handle: name, zernioId };
}

const same = (a, b) => a.network === b.network && sameHandle(a.handle, b.handle);

export async function addAccounts(ctx, project, items) {
  if (!Array.isArray(items) || !items.length) throw fail("Choose at least one account.");
  const accounts = await listAccounts(ctx, project);
  const added = [];
  for (const item of items) {
    const account = readAccount(item);
    if (accounts.some((other) => same(other, account))) {
      if (items.length === 1) throw fail("This account is already in the project.", 409, "handle");
      continue;
    }
    const entry = { id: randomUUID(), ...account, addedAt: Date.now() };
    accounts.push(entry);
    added.push(entry);
  }
  if (accounts.length > ACCOUNTS_MAX) throw fail(`A project can hold ${ACCOUNTS_MAX} accounts.`);
  await ctx.storage.set(projectKey(project), { accounts });
  return added;
}

export async function updateAccount(ctx, project, id, change) {
  const accounts = await listAccounts(ctx, project);
  const index = accounts.findIndex((account) => account.id === id);
  if (index < 0) throw fail("This account is no longer in the project.", 404);
  const before = accounts[index];
  const next = { ...before, ...readAccount({ ...before, ...change }) };
  if (accounts.some((other) => other.id !== id && same(other, next))) throw fail("This account is already in the project.", 409, "handle");
  accounts[index] = next;
  // Another profile or another Zernio account: the figures read so far belong to someone else.
  if (!same(before, next) || (before.zernioId && before.zernioId !== next.zernioId && next.zernioId)) await ctx.storage.delete(historyKey(id));
  await ctx.storage.set(projectKey(project), { accounts });
  return next;
}

export async function removeAccount(ctx, project, id) {
  const accounts = await listAccounts(ctx, project);
  await ctx.storage.set(projectKey(project), { accounts: accounts.filter((account) => account.id !== id) });
  await ctx.storage.delete(historyKey(id));
}

export const publicZernioAccount = (account) => ({
  id: account.id, network: networkOfZernio(account.platform), handle: account.username || "", name: account.displayName || account.username || "",
  profile: account.profile?.name || null, followers: account.followersCount ?? null,
  needsReconnection: account.needsReconnection === true || account.status === "disconnected",
});

// Accounts the project may own: profile links written in its folder, then accounts connected to Zernio.
// Nothing is added until the user confirms.
export async function proposals(ctx, project, zernioAccounts) {
  const accounts = await listAccounts(ctx, project);
  const [{ links, truncated }, connected] = await Promise.all([ctx.noyau.projects.links({ projectId: project, hosts: ALL_HOSTS }), zernioAccounts]);
  const found = [];
  for (const link of links) {
    const profile = parseProfile(link.url);
    if (!profile || accounts.some((other) => same(other, profile))) continue;
    const known = found.find((other) => same(other, profile));
    if (known) known.files += link.count;
    else found.push({ ...profile, files: link.count, file: link.file, zernioId: null });
  }
  for (const item of connected.accounts) {
    if (!item.network || accounts.some(({ zernioId }) => zernioId === item.id)) continue;
    const profile = { network: item.network, handle: readHandle(item.network, item.handle) };
    if (!profile.handle || accounts.some((other) => same(other, profile))) continue;
    const known = found.find((other) => same(other, profile));
    if (known) Object.assign(known, { zernioId: item.id, zernioProfile: item.profile });
    else found.push({ ...profile, files: 0, file: null, zernioId: item.id, zernioProfile: item.profile });
  }
  return { proposals: found.map((item) => ({ ...item, label: NETWORKS[item.network].label })), truncated, zernioError: connected.error };
}
