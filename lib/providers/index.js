// The services this plugin can talk to. Everything else asks here and never names one. README, "Add a service", describes the interface.
import { fail } from "../errors.js";
import buffer from "./buffer/index.js";
import facebook from "./facebook.js";
import instagram from "./instagram.js";
import twitterapis from "./twitterapis.js";
import x from "./x.js";
import youtube from "./youtube.js";
import zernio from "./zernio/index.js";

export const PROVIDERS = [zernio, instagram, facebook, youtube, x, twitterapis, buffer];
// The link of an account to a service that knows accounts by their handle alone.
export const BY_HANDLE = "handle";
const RENEWALS = "renewals";
const DAY = 86_400_000;
const RENEW_BEFORE_MS = 10 * DAY;

const secretOf = (id) => `${id}-key`;
export const providerOf = (id) => PROVIDERS.find((provider) => provider.id === id) || null;
export const isByHandle = (id) => providerOf(id)?.byHandle === true;
export const givesFollowers = (id) => providerOf(id)?.followers !== false;
export const isPaid = (id) => providerOf(id)?.paid === true;
export const networksOf = (id) => providerOf(id)?.networks || [];
export const nameOf = (id) => providerOf(id)?.name || "The service";

export function knownProvider(id) {
  const provider = providerOf(id);
  if (!provider) throw fail("Unknown service.", 404);
  return provider;
}

export async function connectedIds(ctx) {
  const keys = await Promise.all(PROVIDERS.map(({ id }) => ctx.accountSecrets.get(secretOf(id))));
  return PROVIDERS.filter((_, index) => keys[index]).map(({ id }) => id);
}

// The client of a connected service, or null. `options.wait` lets a background run wait when the service is busy.
export async function clientOf(ctx, id, options) {
  const key = id && await ctx.accountSecrets.get(secretOf(id));
  return key && providerOf(id) ? providerOf(id).connect(ctx, key, options) : null;
}

// The services that can do `ability` for an account, the user's choice first.
export function servingAll(account, ability, connected) {
  const able = PROVIDERS.filter(({ id, can }) => can.includes(ability) && connected.includes(id) && account.links?.[id]).map(({ id }) => id);
  const wanted = account.prefer?.[ability === "publish" ? "publish" : "stats"];
  return able.includes(wanted) ? [wanted, ...able.filter((id) => id !== wanted)] : able;
}
export const serving = (account, ability, connected) => servingAll(account, ability, connected)[0] || null;

// Accounts a service gives access to; its error, if any, is returned as text.
async function accountsOf(ctx, { id }) {
  const client = await clientOf(ctx, id);
  if (!client) return { connected: false, accounts: [], error: null };
  try { return { connected: true, accounts: await client.accounts(), error: null }; }
  catch (error) { return { connected: true, accounts: [], error: error.statusCode ? error.message : "The accounts could not be read. Try again." }; }
}

export const connections = async (ctx) => ({
  services: await Promise.all(PROVIDERS.map(async (provider) => {
    const { id, name, site, description, networks, can, credential, byHandle = false, paid = false } = provider;
    return { id, name, site, description, networks, can, credential, byHandle, paid, ...await accountsOf(ctx, provider) };
  })),
});

// The key goes in and never comes back: the page only learns whether one is saved.
export async function connect(ctx, id, value) {
  const provider = knownProvider(id);
  const key = String(value || "").trim();
  if (!/^[\x21-\x7e]{8,4000}$/.test(key)) throw fail(`Paste the whole ${provider.credential.label}.`);
  await provider.connect(ctx, key).verify();
  await ctx.accountSecrets.set(secretOf(id), key);
  await setRenewal(ctx, id, null);
  return connections(ctx);
}

export async function disconnect(ctx, id) {
  await ctx.accountSecrets.delete(secretOf(knownProvider(id).id));
  await setRenewal(ctx, id, null);
  return connections(ctx);
}

async function setRenewal(ctx, id, value) {
  const { [id]: before, ...others } = (await ctx.storage.get(RENEWALS)) || {};
  if (before || value) await ctx.storage.set(RENEWALS, { ...others, ...(value ? { [id]: value } : {}) });
}

// Keys with an end date are renewed ahead of it. The first renewal of a pasted key tells its date; a failure is tried again the next day.
export async function renewKeys(ctx, now) {
  const renewals = (await ctx.storage.get(RENEWALS)) || {};
  for (const provider of PROVIDERS.filter(({ renew }) => renew)) {
    const { triedAt = 0, expiresAt = 0 } = renewals[provider.id] || {};
    if (expiresAt - now > RENEW_BEFORE_MS || now - triedAt < DAY) continue;
    const key = await ctx.accountSecrets.get(secretOf(provider.id));
    if (!key) continue;
    // The figures read next say what is wrong with a key that cannot be renewed.
    const fresh = await provider.renew(ctx, key, now).catch(() => null);
    // Replaced or deleted by the user in the meantime: theirs wins.
    if (await ctx.accountSecrets.get(secretOf(provider.id)) !== key) continue;
    if (fresh) await ctx.accountSecrets.set(secretOf(provider.id), fresh.key);
    await setRenewal(ctx, provider.id, { triedAt: now, expiresAt: fresh?.expiresAt || expiresAt });
  }
}
