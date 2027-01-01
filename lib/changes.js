// Accounts an agent asks to add or remove, which the person accepts on a card of Noyau. Noyau calls `plan` for the card and `apply` after the tap, and writes every sentence itself.
// Both answer in the closed format of Noyau's docs/plugins.md, "Changes an agent may ask for": one field more and the card is refused.
import { randomUUID } from "node:crypto";
import { ACCOUNTS_MAX, changing, commentAccounts, forgetFigures, historyKey, linkFor, listAccounts, matchesOf, projectKey, proposals, readAccount, same } from "./accounts.js";
import { readFile } from "./agents.js";
import { connectedIds, usedIds } from "./connections.js";
import { fail } from "./errors.js";
import { MANUAL } from "./manual.js";
import { sameKind } from "./networks.js";
import { heldFor, within } from "./posts.js";
import { isByHandle, isPaid, nameOf, networksOf, providerOf, serviceOf, serving } from "./providers/index.js";
import { accountsOf } from "./services.js";

// Noyau waits 10 seconds for a route: a service slower than this is said to be unknown.
const READ_MS = 4000;
const asList = (value) => (Array.isArray(value) ? value : []);

// What only the network or the folder says, read before the lock: nobody waits for it. Nothing here asks a paid service.
async function readAround(ctx, project) {
  const connected = await connectedIds(ctx, project);
  const services = Promise.all(connected.map(async (id) => {
    const reply = isByHandle(id) ? { accounts: [], error: null } : await within(accountsOf(ctx, { id }).catch(() => null), READ_MS);
    // `isKnown`: the service gave its list.
    return { id, name: nameOf(id), connected: true, byHandle: isByHandle(id), networks: networksOf(id), connection: { id }, accounts: reply?.accounts || [], error: null, isKnown: Boolean(reply && !reply.error) };
  }));
  const found = proposals(ctx, project, services.then((list) => ({ services: list })), readFile(ctx, project)).catch(() => null);
  const [list, proposed, comments] = await Promise.all([services, within(found, READ_MS + 500), within(commentAccounts(ctx, project), READ_MS)]);
  return { connected, services: list, proposed, comments: comments || [] };
}

// An agent can write the folder and the file of the agents itself: where the account comes from is said as it is.
function originOf(account, { services, proposed }) {
  if (services.some(({ accounts }) => matchesOf(account, accounts).length)) return "service";
  const known = proposed?.proposals.find((item) => same(item, account));
  if (known?.comments) return "comments";
  if (known?.playbook) return "playbook";
  if (known?.files) return "folder";
  if (known?.agents) return "agents";
  return !proposed || proposed.truncated || services.some(({ isKnown, networks }) => !isKnown && networks.includes(account.network)) ? "unknown" : "none";
}

// What the next update will do with a new account: the services it is linked to by itself, the one that reads it, and one that can publish there.
function addedEffect(account, around) {
  const serves = around.services.filter(({ networks }) => networks.includes(account.network));
  const links = Object.fromEntries(serves.map(({ id, accounts }) => [id, linkFor(account, id, accounts)]).filter(([, link]) => link));
  const reader = serving({ ...account, links }, "stats", around.connected);
  const publishers = serves.filter(({ id }) => providerOf(id).can.includes("publish"));
  const publisher = publishers.find(({ id, accounts }) => links[id] && accounts.find((item) => item.id === links[id])?.publishes !== false);
  return {
    network: account.network, handle: account.handle, origin: originOf(account, around), paidBy: reader && isPaid(reader) ? serviceOf(reader) : null,
    publishesBy: publisher ? serviceOf(publisher.id) : publishers.some(({ isKnown }) => !isKnown) ? "unknown" : null,
  };
}

async function removedEffect(ctx, project, account, { comments }) {
  const history = (await ctx.storage.get(historyKey(account.id))) || {};
  return {
    network: account.network, handle: account.handle, figuresSince: Object.keys(history).sort()[0] || null,
    typedDays: Object.values(history).filter((day) => day[MANUAL]).length, plannedPosts: await heldFor(ctx, project, account.id),
    comments: comments.some((item) => item.isUsed && same(item, account)),
  };
}

// The accounts to write and what it does. Refused as a whole: Noyau knows these codes.
async function work(ctx, { project, add, remove }, around) {
  const [accounts, used] = [await listAccounts(ctx, project), await usedIds(ctx, project)];
  const added = asList(add).map(({ network, handle } = {}) => readAccount({ network, handle }, used));
  const removed = asList(remove).map(({ network, handle } = {}) => {
    const wanted = readAccount({ network, handle }, used);
    const account = accounts.find((item) => same(item, wanted) && sameKind(item.handle, wanted.handle));
    if (!account) throw fail("This account is not in the project.", 404, "absent");
    return account;
  });
  if (!added.length && !removed.length) throw fail("Choose at least one account.");
  if (new Set(removed).size !== removed.length) throw fail("Name each account once.", 409, "absent");
  if (added.some((account, index) => [...accounts, ...added.slice(0, index)].some((other) => same(other, account)))) throw fail("This account is already in the project.", 409, "present");
  const left = accounts.filter((account) => !removed.includes(account));
  if (left.length + added.length > ACCOUNTS_MAX) throw fail(`A project can hold ${ACCOUNTS_MAX} accounts.`, 409, "full");
  const effect = { add: added.map((account) => addedEffect(account, around)), remove: await Promise.all(removed.map((account) => removedEffect(ctx, project, account, around))) };
  return { left, added, removed, effect };
}

// The same as what the person read, or less: no more posts that stay planned, no more days typed by hand, no older figures.
const isSame = (now, shown, names) => names.every((name) => now[name] === shown?.[name]);
const isNoOlder = (now, shown) => now === null || (typeof shown === "string" && now >= shown);
const isNoMore = (now, shown) => isSame(now, shown, ["network", "handle", "comments"]) && now.typedDays <= shown.typedDays && now.plannedPosts <= shown.plannedPosts && isNoOlder(now.figuresSince, shown.figuresSince);
function isAccepted(now, shown) {
  const [add, remove] = [asList(shown?.add), asList(shown?.remove)];
  return add.length === now.add.length && remove.length === now.remove.length
    && now.add.every((item, index) => isSame(item, add[index], Object.keys(item))) && now.remove.every((item, index) => isNoMore(item, remove[index]));
}

export async function planChange(ctx, body) {
  projectKey(body.project);
  return (await work(ctx, body, await readAround(ctx, body.project))).effect;
}

// Everything in one writing, or nothing.
export async function applyChange(ctx, body) {
  const key = projectKey(body.project);
  const around = await readAround(ctx, body.project);
  return changing(ctx, body.project, async () => {
    const { left, added, removed, effect } = await work(ctx, body, around);
    if (!isAccepted(effect, body.shown)) return { status: 409, body: { code: "outdated", effect } };
    await ctx.storage.set(key, { accounts: [...left, ...added.map((account) => ({ id: randomUUID(), ...account, addedAt: Date.now() }))] });
    for (const { id } of removed) await forgetFigures(ctx, id);
    return { ok: true };
  });
}
