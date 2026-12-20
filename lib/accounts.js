// Social accounts of each project, kept in the Noyau account's own plugin storage.
import { randomUUID } from "node:crypto";
import { fail } from "./errors.js";
import { ALL_HOSTS, NETWORKS, NETWORK_IDS, parseProfile, readHandle, sameHandle } from "./networks.js";
import { knownProvider, nameOf } from "./providers/index.js";

const PROJECT = /^project-[a-z0-9]+-[a-f0-9]{6}$/;
const ACCOUNTS_MAX = 50;
const LINK = /^[\w:.@/-]{1,200}$/;
const CHOICES = ["stats", "publish"];
export const historyKey = (id) => `history.${id}`;
export const gridKey = (id) => `grid.${id}`;

export function projectKey(id) {
  if (!PROJECT.test(String(id || ""))) throw fail("Choose a project first.");
  return `project.${id}`;
}

export const listAccounts = async (ctx, project) => (await ctx.storage.get(projectKey(project)))?.accounts || [];

export async function allAccounts(ctx) {
  const keys = (await ctx.storage.list()).filter((key) => key.startsWith("project."));
  return (await Promise.all(keys.map((key) => ctx.storage.get(key)))).flatMap((item) => item?.accounts || []);
}

// `links`: the account's id in each service that serves it. `prefer`: the service chosen when several can do the same work.
function readAccount({ network, handle, links = {}, prefer = {} } = {}, before = null) {
  if (!NETWORK_IDS.includes(network)) throw fail("Choose a network.");
  const name = readHandle(network, handle);
  if (!name) throw fail(`Enter a valid ${NETWORKS[network].label} handle or profile link.`, 400, "handle");
  const kept = { ...(before?.network === network ? before.links : {}) };
  for (const [id, link] of Object.entries(links || {})) {
    knownProvider(id);
    if (!link) delete kept[id];
    else if (LINK.test(String(link))) kept[id] = String(link);
    else throw fail(`Unknown ${nameOf(id)} account.`);
  }
  const chosen = { ...before?.prefer, ...prefer };
  return { network, handle: name, links: kept, prefer: Object.fromEntries(CHOICES.filter((use) => kept[chosen[use]]).map((use) => [use, chosen[use]])) };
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
  const next = { ...before, ...readAccount(change, before) };
  if (accounts.some((other) => other.id !== id && same(other, next))) throw fail("This account is already in the project.", 409, "handle");
  accounts[index] = next;
  // Another profile, or another account of the same service: the figures read so far belong to someone else.
  if (!same(before, next) || Object.entries(next.links).some(([id, link]) => before.links[id] && before.links[id] !== link)) await ctx.storage.delete(historyKey(id));
  await ctx.storage.set(projectKey(project), { accounts });
  return next;
}

export async function removeAccount(ctx, project, id) {
  const accounts = await listAccounts(ctx, project);
  await ctx.storage.set(projectKey(project), { accounts: accounts.filter((account) => account.id !== id) });
  await Promise.all([historyKey(id), gridKey(id)].map((key) => ctx.storage.delete(key)));
}

// Accounts the project may own: profile links written in its folder, then accounts of the connected services.
// Nothing is added until the user confirms.
export async function proposals(ctx, project, connected) {
  const accounts = await listAccounts(ctx, project);
  const [{ links, truncated }, { services }] = await Promise.all([ctx.noyau.projects.links({ projectId: project, hosts: ALL_HOSTS }), connected]);
  const found = [];
  for (const link of links) {
    const profile = parseProfile(link.url);
    if (!profile || accounts.some((other) => same(other, profile))) continue;
    const known = found.find((other) => same(other, profile));
    if (known) known.files += link.count;
    else found.push({ ...profile, files: link.count, file: link.file, links: {}, services: [] });
  }
  for (const service of services) for (const item of service.accounts) {
    if (accounts.some((account) => account.links[service.id] === item.id)) continue;
    const profile = { network: item.network, handle: readHandle(item.network, item.handle) };
    if (!profile.handle || accounts.some((other) => same(other, profile))) continue;
    let entry = found.find((other) => same(other, profile));
    if (!entry) found.push(entry = { ...profile, files: 0, file: null, links: {}, services: [] });
    if (entry.links[service.id]) continue;
    entry.links[service.id] = item.id;
    entry.services.push({ name: service.name, group: item.group });
  }
  return { proposals: found.map((item) => ({ ...item, label: NETWORKS[item.network].label })), truncated, errors: services.map(({ error }) => error).filter(Boolean) };
}
