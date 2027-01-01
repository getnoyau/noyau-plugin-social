// Social accounts of each project, kept in the Noyau account's own plugin storage.
import { randomUUID } from "node:crypto";
import { usedIds } from "./connections.js";
import { fail } from "./errors.js";
import { ALL_HOSTS, NETWORKS, NETWORK_IDS, parseProfile, readHandle, sameHandle, sameKind } from "./networks.js";
import { isOwnPage, ownAccount } from "./own-pages.js";
import { projectKey } from "./project.js";
import { BY_HANDLE, isByHandle, knownProvider, nameOf, networksOf, serviceOf } from "./providers/index.js";
import { exclusive } from "./queue.js";

export { projectKey };

export const ACCOUNTS_MAX = 50;
const LINK = /^[\w:.@/-]{1,200}$/;
const CHOICES = ["stats", "publish"];
export const historyKey = (id) => `history.${id}`;
export const gridKey = (id) => `grid.${id}`;
export const totalsKey = (id) => `totals.${id}`;

// Two accounts of one network are next to each other.
export function byNetwork(accounts) {
  const networks = [...new Set(accounts.map(({ network }) => network))];
  return [...accounts].sort((a, b) => networks.indexOf(a.network) - networks.indexOf(b.network));
}

export const listAccounts = async (ctx, project) => (await ctx.storage.get(projectKey(project)))?.accounts || [];
// The record stays once the project had accounts, even when the user removed them all.
export const neverHadAccounts = async (ctx, project) => !(await ctx.storage.get(projectKey(project)));
// The accounts were added from the file of the project's agents, and the user has not changed them since.
export const addedByAgents = async (ctx, project) => (await ctx.storage.get(projectKey(project)))?.from === "agents";

export async function allProjects(ctx) {
  const keys = (await ctx.storage.list()).filter((key) => key.startsWith("project."));
  return Promise.all(keys.map(async (key) => ({ project: key.slice("project.".length), accounts: (await ctx.storage.get(key))?.accounts || [] })));
}
export const allAccounts = async (ctx) => (await allProjects(ctx)).flatMap(({ project, accounts }) => accounts.map((account) => ({ ...account, project })));

// `links`: the account's id in each connection that serves it. `prefer`: the service chosen when several can do the same work.
// `unlinked`: the connections the user chose not to link, left alone by linkAccounts. `used`: the connections of the project, the only ones a new link can name.
// `checked`: the links the person chose or confirmed, by connection. Another handle or another link asks again.
export function readAccount({ network, handle, links = {}, prefer = {} } = {}, used, before = null) {
  if (!NETWORK_IDS.includes(network)) throw fail("Choose a network.");
  const name = readHandle(network, handle);
  if (!name) throw fail(`Enter a valid ${NETWORKS[network].label} handle or profile link.`, 400, "handle");
  const kept = { ...(before?.network === network ? before.links : {}) };
  const unlinked = new Set(before?.network === network ? before.unlinked : []);
  const checked = before?.network === network && sameHandle(before.handle, name) && sameKind(before.handle, name) ? { ...before.checked } : {};
  for (const [id, link] of Object.entries(links || {})) {
    knownProvider(id);
    if (kept[id] && kept[id] === link) continue;
    if (!used.includes(id)) throw fail(`This project does not use this ${nameOf(id)} connection.`, 400);
    if (!link) { delete kept[id]; unlinked.add(id); }
    else if (LINK.test(String(link))) { kept[id] = isByHandle(id) ? BY_HANDLE : String(link); checked[id] = kept[id]; unlinked.delete(id); }
    else throw fail(`Unknown ${nameOf(id)} account.`);
  }
  const chosen = { ...before?.prefer, ...prefer };
  const serves = new Set(Object.keys(kept).map(serviceOf));
  return { network, handle: name, links: kept, unlinked: [...unlinked], checked: Object.fromEntries(Object.entries(checked).filter(([id, link]) => kept[id] === link)), prefer: Object.fromEntries(CHOICES.filter((use) => chosen[use] && serves.has(serviceOf(chosen[use]))).map((use) => [use, serviceOf(chosen[use])])) };
}

// Every change reads the accounts of a project and writes them back: one at a time. Never one inside another.
export const changing = (ctx, project, work) => exclusive(`accounts/${ctx.profile?.id}/${project}`, work);

export const same = (a, b) => a.network === b.network && sameHandle(a.handle, b.handle);

export const matchesOf = (account, offered) => offered.filter((item) => same(account, item) && sameKind(account.handle, item.handle));

// The accounts of a service that can be this one. A service that knows accounts by their handle has every one of its networks.
export const matchesIn = (id, account, offered) => (isByHandle(id) ? [{ id: BY_HANDLE }] : matchesOf(account, offered));
// What to ask a service for this account.
export const askedAs = (id, account) => (isByHandle(id) ? account.handle : account.links[id]);

const linkable = (account, id) => networksOf(id).includes(account.network) && !account.links?.[id] && !account.unlinked?.includes(id);
// The link this account gets by itself: the only account of the service that can be it.
export function linkFor(account, id, offered) {
  const matches = linkable(account, id) ? matchesIn(id, account, offered) : [];
  return matches.length === 1 ? matches[0].id : null;
}
export const anyToLink = (accounts, id) => accounts.some((account) => linkable(account, id));

// Links the accounts already followed, in every project, to the one account with the same handle in each connection the project uses.
// A link or a choice of the user is never changed, and nothing is added to a project.
export async function linkAccounts(ctx, services) {
  let linked = 0;
  for (const key of (await ctx.storage.list()).filter((name) => name.startsWith("project."))) {
    const project = key.slice("project.".length);
    linked += await changing(ctx, project, () => linkProject(ctx, project, services));
  }
  return linked;
}
async function linkProject(ctx, project, services) {
  const { accounts = [], ...rest } = (await ctx.storage.get(projectKey(project))) || {};
  const used = await usedIds(ctx, project);
  let linked = 0;
  for (const account of accounts) for (const { id, accounts: offered } of services.filter((service) => used.includes(service.id))) {
    const link = linkFor(account, id, offered);
    if (!link) continue;
    account.links = { ...account.links, [id]: link };
    linked += 1;
  }
  if (linked) await ctx.storage.set(projectKey(project), { ...rest, accounts });
  return linked;
}

// `first`: the accounts listed by the project's agents, as many as fit, only if the project still has no record.
export const addAccounts = (ctx, project, items, { first = false } = {}) => changing(ctx, project, async () => {
  if (!Array.isArray(items) || !items.length) throw fail("Choose at least one account.");
  if (first && !await neverHadAccounts(ctx, project)) return [];
  const [accounts, used] = [await listAccounts(ctx, project), await usedIds(ctx, project)];
  const added = [];
  for (const item of items) {
    if (first && accounts.length === ACCOUNTS_MAX) break;
    const account = readAccount(item, used);
    if (accounts.some((other) => same(other, account))) {
      if (items.length === 1) throw fail("This account is already in the project.", 409, "handle");
      continue;
    }
    const entry = { id: randomUUID(), ...account, addedAt: Date.now() };
    accounts.push(entry);
    added.push(entry);
  }
  if (accounts.length > ACCOUNTS_MAX) throw fail(`A project can hold ${ACCOUNTS_MAX} accounts.`);
  await ctx.storage.set(projectKey(project), { accounts, ...(first ? { from: "agents" } : {}) });
  return added;
});

export const updateAccount = (ctx, project, id, change) => changing(ctx, project, async () => {
  const accounts = await listAccounts(ctx, project);
  const index = accounts.findIndex((account) => account.id === id);
  if (index < 0) throw fail("This account is no longer in the project.", 404);
  const before = accounts[index];
  const next = { ...before, ...readAccount(change, await usedIds(ctx, project), before) };
  if (accounts.some((other) => other.id !== id && same(other, next))) throw fail("This account is already in the project.", 409, "handle");
  accounts[index] = next;
  // Another profile, or another account of the same service: the figures read so far belong to someone else.
  if (!same(before, next) || Object.entries(next.links).some(([id, link]) => before.links[id] && before.links[id] !== link)) await Promise.all([historyKey(id), totalsKey(id)].map((key) => ctx.storage.delete(key)));
  await ctx.storage.set(projectKey(project), { accounts });
  return next;
});

// The person says that a link is the right one: it is remembered, and nothing else changes.
export const confirmLink = (ctx, project, id, { connection, link } = {}) => changing(ctx, project, async () => {
  const accounts = await listAccounts(ctx, project);
  const account = accounts.find((item) => item.id === id);
  if (!account) throw fail("This account is no longer in the project.", 404);
  if (typeof link !== "string" || !link || account.links[connection] !== link) throw fail("This link has changed. Look at it again.", 409);
  account.checked = { ...account.checked, [connection]: link };
  await ctx.storage.set(projectKey(project), { ...await ctx.storage.get(projectKey(project)), accounts });
});

// Everything read or typed for an account that left its project.
export const forgetFigures = (ctx, id) => Promise.all([historyKey(id), gridKey(id), totalsKey(id)].map((key) => ctx.storage.delete(key)));

export const removeAccount = (ctx, project, id) => changing(ctx, project, async () => {
  const accounts = await listAccounts(ctx, project);
  await ctx.storage.set(projectKey(project), { accounts: accounts.filter((account) => account.id !== id) });
  await forgetFigures(ctx, id);
});

// A key that reads any account by its handle (YouTube) brings none of its own: the project's channel comes first, ready to be read with it.
function channelsFirst(proposals, accounts, services) {
  const first = services.filter(({ connected, byHandle, networks }) => connected && byHandle && networks.length === 1 && !accounts.some(({ network }) => network === networks[0]))
    .flatMap(({ name, connection, networks: [network] }) => { const item = ownAccount(network, proposals); return item ? [{ item, name, id: connection.id }] : []; });
  return [...new Set(first.map(({ item }) => item))].map((item) => {
    const readers = first.filter((entry) => entry.item === item);
    return { ...item, links: { ...item.links, [readers[0].id]: BY_HANDLE }, connected: readers[0].name };
  }).concat(proposals.filter((item) => !first.some((entry) => entry.item === item)));
}

// The accounts the person chose for the comments of this project. An older Noyau, or one without comments here, has none.
// `isUsed`: comments or answers are on for it.
export async function commentAccounts(ctx, project) {
  const view = await Promise.resolve(ctx.noyau.comments?.view?.({ projectId: project })).catch(() => null);
  return (view?.networks || []).filter(({ id, handle }) => handle && NETWORK_IDS.includes(id)).map(({ id, handle, isOn, ownAnswersOn }) => ({ network: id, handle: readHandle(id, handle), isUsed: Boolean(isOn || ownAnswersOn) })).filter(({ handle }) => handle);
}

// Accounts the project may own: those of its comments, those its own playbooks made (a proof Noyau checked), profile links written in its folder, accounts listed by its agents, then accounts of the connected services.
// `sure`: ticked in advance. The account chosen for the comments, one made by a playbook, else the only one of its network in the folder, when a page of the project shows it.
// Nothing here is added until the user confirms. Only a project that never had accounts takes those of its agents by itself: opening.js.
export async function proposals(ctx, project, connected, agentsFile) {
  const accounts = await listAccounts(ctx, project);
  const [{ links, truncated }, { services }, file, comments] = await Promise.all([ctx.noyau.projects.links({ projectId: project, hosts: ALL_HOSTS }), connected, agentsFile, commentAccounts(ctx, project)]);
  const found = comments.filter((profile) => !accounts.some((other) => same(other, profile))).map(({ network, handle }) => ({ network, handle, files: 0, file: null, comments: true, links: {}, services: [] }));
  for (const link of links) {
    const profile = parseProfile(link.url);
    if (!profile || accounts.some((other) => same(other, profile))) continue;
    const known = found.find((other) => same(other, profile));
    const shown = isOwnPage(link.file);
    const made = link.source === "playbook" ? { playbook: true } : {};
    if (known) {
      if (link.file && (!known.file || (shown && !known.shown))) known.file = link.file;
      known.files += link.count;
      known.shown ||= shown;
      Object.assign(known, made);
    } else found.push({ ...profile, files: link.count, file: link.file, shown, ...made, links: {}, services: [] });
  }
  for (const { network, handle } of file?.accounts || []) {
    const profile = { network, handle };
    if (accounts.some((other) => same(other, profile))) continue;
    const known = found.find((other) => same(other, profile));
    if (known) known.agents = true;
    else found.push({ ...profile, files: 0, file: null, agents: true, links: {}, services: [] });
  }
  // Accounts a service gives without their address: the person says which one it is.
  const unknown = [];
  for (const service of services) for (const item of service.accounts) {
    const { id } = service.connection;
    if (accounts.some((account) => account.links[id] === item.id)) continue;
    if (item.unknown) { unknown.push({ network: item.network, label: NETWORKS[item.network].label, name: item.name || item.id, service: service.name, group: item.group }); continue; }
    const profile = { network: item.network, handle: readHandle(item.network, item.handle) };
    if (!profile.handle || accounts.some((other) => same(other, profile))) continue;
    let entry = found.find((other) => same(other, profile));
    if (!entry) found.push(entry = { ...profile, files: 0, file: null, links: {}, services: [] });
    if (entry.links[id]) continue;
    entry.links[id] = item.id;
    entry.services.push({ name: service.name, group: item.group });
  }
  // A search that was cut short cannot say that it is the only one.
  const isOnly = ({ network }) => !truncated && found.filter((item) => item.network === network && (item.files || item.comments || item.playbook)).length === 1;
  const all = found.map(({ shown, ...item }) => ({ ...item, label: NETWORKS[item.network].label, sure: Boolean(item.comments || item.playbook || (shown && isOnly(item))) }));
  const madeFirst = [...all].sort((a, b) => Number(Boolean(b.playbook)) - Number(Boolean(a.playbook)));
  return { proposals: channelsFirst(madeFirst, accounts, services), unknown, truncated, errors: [file, ...services].map((source) => source?.error).filter(Boolean) };
}
