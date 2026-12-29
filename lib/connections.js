// The keys of the services. A service can hold several, each one a connection with its own id and name, and each project says which one it uses.
// The first connection of a service bears the id of the service ("zernio"), the others add their own part ("zernio.k3x9a2").
// Links of accounts, planned posts and figures name the connection they belong to.
import { randomBytes } from "node:crypto";
import { fail } from "./errors.js";
import { atHandle } from "./networks.js";
import { projectKey } from "./project.js";
import { forgetOutbox, keepThere } from "./outbox.js";
import { PROVIDERS, isHeldHere, knownProvider, nameOf, providerOf, serviceOf } from "./providers/index.js";
import { savedRights } from "./providers/publish-right.js";
import { exclusive } from "./queue.js";

// { [id]: { name, auto, project } }. `auto`: the name was not typed. `project`: the one it was added for. A connection without its key is kept for the posts it holds.
const CONNECTIONS = "connections";
// { [project]: { [service]: id, or null for none } }. A project that never chose uses the first connection.
const USES = "uses";
const RENEWALS = "renewals";
const DAY = 86_400_000;
const RENEW_BEFORE_MS = 10 * DAY;
const NAME_MAX = 40;
// Noyau keeps 20 secrets for each plugin and account.
const KEYS_MAX = 20;

const secretOf = (id) => `${id}-key`;
const hasKey = async (ctx, id) => Boolean(await ctx.accountSecrets.get(secretOf(id)));
const read = async (ctx, key) => (await ctx.storage.get(key)) || {};
const change = (ctx, key, work) => exclusive(`${key}/${ctx.profile?.id}`, async () => { const value = await read(ctx, key); await ctx.storage.set(key, work(value) || value); });

const chosen = (uses, project, service) => { const id = uses[project]?.[service]; return id === undefined ? service : id; };
const withKey = async (ctx, ids) => { const found = await Promise.all(ids.map((id) => hasKey(ctx, id))); return ids.filter((_, index) => found[index]); };

// The connections this project uses, connected or not, in the order of the services.
export async function usedIds(ctx, project) {
  const uses = await read(ctx, USES);
  return PROVIDERS.map(({ id }) => chosen(uses, project, id)).filter(Boolean);
}
export const connectedIds = async (ctx, project) => withKey(ctx, await usedIds(ctx, project));

// Every connection that has its key, whoever uses it.
export const allConnected = async (ctx) => withKey(ctx, [...PROVIDERS.map(({ id }) => id), ...Object.keys(await read(ctx, CONNECTIONS)).filter((id) => id !== serviceOf(id) && providerOf(id))]);

// What a service keeps for itself, such as its count of requests, belongs to one connection.
function scoped(ctx, id) {
  if (id === serviceOf(id)) return ctx;
  const own = (key) => (key === "refreshed" ? key : `${key}@${id}`);
  const { storage } = ctx;
  return Object.create(ctx, { storage: { value: { get: (key) => storage.get(own(key)), set: (key, value) => storage.set(own(key), value), delete: (key) => storage.delete(own(key)) } } });
}
const open = (ctx, id, key, options) => providerOf(id).connect(scoped(ctx, id), key, options);

// What a connection last said of its right to publish, by account: lib/providers/publish-right.js.
export const rightsOf = (ctx, id) => savedRights(scoped(ctx, id), serviceOf(id));

// Sends the planned posts whose time has come, for the services that cannot do it themselves.
export async function sendDue(ctx, now) {
  for (const id of (await allConnected(ctx)).filter(isHeldHere)) await (await clientOf(ctx, id))?.flush(now);
}

// The client of a connection, or null. `options.wait` lets a background run wait when the service is busy.
export async function clientOf(ctx, id, options) {
  const key = id && providerOf(id) && await ctx.accountSecrets.get(secretOf(id));
  return key ? open(ctx, id, key, options) : null;
}

async function known(ctx, id) {
  knownProvider(id);
  if (id !== serviceOf(id) && !(await read(ctx, CONNECTIONS))[id]) throw fail("This connection no longer exists.", 404);
  return id;
}

const choose = (ctx, project, id, service = serviceOf(id)) => change(ctx, USES, (uses) => ({ ...uses, [project]: { ...uses[project], [service]: id } }));

// The connection a new key goes to. Without a project, the first one.
async function targetOf(ctx, id, { project, shared, separate }) {
  if (id !== serviceOf(id) || !project || shared) return known(ctx, id);
  const all = await read(ctx, CONNECTIONS);
  const used = chosen(await read(ctx, USES), project, id);
  for (const own of Object.keys(all).filter((item) => item !== id && serviceOf(item) === id && all[item].project === project)) {
    // The one that lost its key comes back with the posts it holds.
    if (!await hasKey(ctx, own) || (own === used && !separate)) return own;
  }
  return `${id}.${randomBytes(3).toString("hex")}`;
}

const tidy = (name) => String(name || "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
// Two connections of one service never bear the same name.
function unique(all, id, name) {
  const taken = new Set(Object.entries(all).filter(([other]) => other !== id && serviceOf(other) === serviceOf(id)).map(([, item]) => item.name));
  if (!taken.has(name)) return name;
  let number = 2;
  while (taken.has(`${name} ${number}`)) number += 1;
  return `${name} ${number}`;
}

// Named after its first account until the user says otherwise. `accounts` is null when they could not be read: the next reading gives the name.
export const nameAfter = (ctx, id, accounts, more = {}) => change(ctx, CONNECTIONS, (all) => {
  const before = all[id] || {};
  if (before.name && before.auto !== true) return { ...all, [id]: { ...before, ...more } };
  if (!accounts) return { ...all, [id]: { ...before, ...more } };
  const [first] = accounts;
  return { ...all, [id]: { ...before, ...more, auto: true, name: unique(all, id, first?.handle && !first.unknown ? tidy(atHandle(first.handle.replace(/^@/, ""))) : tidy(first?.name) || `${nameOf(id)} key`) } };
});

export async function rename(ctx, id, name) {
  await known(ctx, id);
  const next = tidy(name);
  if (!next) throw fail("Enter a name.", 400, "name");
  await change(ctx, CONNECTIONS, (all) => {
    if (unique(all, id, next) !== next) throw fail(`Another ${nameOf(id)} connection has this name.`, 409, "name");
    const { auto: _auto, ...before } = all[id] || {};
    return { ...all, [id]: { ...before, name: next } };
  });
}

// The key goes in and never comes back: the page only learns whether one is saved.
// `id`: a service, or one of its connections to replace its key. `project`: the key is for this project alone. `shared`: it is the first one, for every project.
// `separate`: never in place of the key this project already has.
export async function connect(ctx, id, { key: value, project = null, shared = false, separate = false } = {}) {
  const provider = knownProvider(id);
  if (project) projectKey(project);
  const key = String(value || "").trim();
  if (!/^[\x21-\x7e]{8,4000}$/.test(key)) throw fail(`Paste the whole ${provider.credential.label}.`);
  const target = await targetOf(ctx, id, { project, shared, separate });
  const all = await allConnected(ctx);
  if (!all.includes(target) && all.length >= KEYS_MAX) throw fail(`Social can keep ${KEYS_MAX} keys. Disconnect one first.`, 409);
  const client = open(ctx, target, key);
  await client.verify();
  await ctx.accountSecrets.set(secretOf(target), key);
  await setRenewal(ctx, target, null);
  await nameAfter(ctx, target, await client.accounts().catch(() => null), target === serviceOf(target) ? {} : { project: (await read(ctx, CONNECTIONS))[target]?.project || project });
  // A project that never chose already follows the first connection.
  if (project && chosen(await read(ctx, USES), project, serviceOf(target)) !== target) await choose(ctx, project, target);
}

// The projects that had chosen it are left without one: they never fall back on the key of another.
// Returns what is known of the planned posts its service has, or may have.
export async function disconnect(ctx, id) {
  await ctx.accountSecrets.delete(secretOf(await known(ctx, id)));
  // Without a key nothing sends them, and a key added later must not bring them back. What the service already has, it publishes.
  const left = isHeldHere(id) ? await (providerOf(id).handsOver ? keepThere : forgetOutbox)(scoped(ctx, id), serviceOf(id), nameOf(id)) : null;
  await setRenewal(ctx, id, null);
  await change(ctx, USES, (uses) => Object.fromEntries(Object.entries(uses).map(([project, own]) => [project, own[serviceOf(id)] === id ? { ...own, [serviceOf(id)]: null } : own])));
  return left || [];
}

// The connection a project uses for a service, or none with null.
export async function use(ctx, service, { project, connection = null } = {}) {
  projectKey(project);
  if (service !== knownProvider(service).id) throw fail("Unknown service.", 404);
  if (connection !== null && (serviceOf(connection) !== service || !await hasKey(ctx, await known(ctx, String(connection))))) throw fail("This connection no longer exists.", 404);
  await choose(ctx, project, connection, service);
}

// What the page says of the connections of a service: the one this project uses, the others it could use, and the projects behind each one.
// `projects`: those with accounts in Social. Without an account, only a choice counts.
export async function connectionsOf(ctx, project, projects) {
  const [all, uses, connected] = await Promise.all([read(ctx, CONNECTIONS), read(ctx, USES), allConnected(ctx)]);
  const others = [...new Set([...projects, ...Object.keys(uses)])].filter((id) => id !== project);
  const about = (id) => ({ id, name: all[id]?.name || `${nameOf(id)} key`, projects: others.filter((other) => chosen(uses, other, serviceOf(id)) === id && (projects.includes(other) || uses[other]?.[serviceOf(id)])) });
  return (service) => {
    const used = chosen(uses, project, service);
    return { connection: connected.includes(used) ? about(used) : null, choices: connected.filter((id) => serviceOf(id) === service && id !== used).map(about) };
  };
}
export const connectionName = async (ctx, id) => (await read(ctx, CONNECTIONS))[id]?.name || `${nameOf(id)} key`;
export const isNamed = async (ctx, id) => Boolean((await read(ctx, CONNECTIONS))[id]?.name);

const setRenewal = async (ctx, id, value) => {
  if (value || (await read(ctx, RENEWALS))[id]) await change(ctx, RENEWALS, ({ [id]: _before, ...others }) => ({ ...others, ...(value ? { [id]: value } : {}) }));
};

// Keys with an end date are renewed ahead of it. The first renewal of a pasted key tells its date; a failure is tried again the next day.
export async function renewKeys(ctx, now) {
  const renewals = await read(ctx, RENEWALS);
  for (const id of (await allConnected(ctx)).filter((item) => providerOf(item).renew)) {
    const { triedAt = 0, expiresAt = 0 } = renewals[id] || {};
    if (expiresAt - now > RENEW_BEFORE_MS || now - triedAt < DAY) continue;
    const key = await ctx.accountSecrets.get(secretOf(id));
    if (!key) continue;
    // The figures read next say what is wrong with a key that cannot be renewed.
    const fresh = await providerOf(id).renew(scoped(ctx, id), key, now).catch(() => null);
    // Replaced or deleted by the user in the meantime: theirs wins.
    if (await ctx.accountSecrets.get(secretOf(id)) !== key) continue;
    if (fresh) await ctx.accountSecrets.set(secretOf(id), fresh.key);
    await setRenewal(ctx, id, { triedAt: now, expiresAt: fresh?.expiresAt || expiresAt });
  }
}
