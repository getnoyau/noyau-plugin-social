// The services this plugin can talk to. Everything else asks here and never names one. README, "Add a service", describes the interface.
import { fail } from "../errors.js";
import zernio from "./zernio/index.js";

export const PROVIDERS = [zernio];

const secretOf = (id) => `${id}-key`;
export const providerOf = (id) => PROVIDERS.find((provider) => provider.id === id) || null;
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
    const { id, name, site, description, networks, can, credential } = provider;
    return { id, name, site, description, networks, can, credential, ...await accountsOf(ctx, provider) };
  })),
});

// The key goes in and never comes back: the page only learns whether one is saved.
export async function connect(ctx, id, value) {
  const provider = knownProvider(id);
  const key = String(value || "").trim();
  if (!/^[\x21-\x7e]{8,4000}$/.test(key)) throw fail(`Paste the whole ${provider.credential.label}.`);
  await provider.connect(ctx, key).verify();
  await ctx.accountSecrets.set(secretOf(id), key);
  return connections(ctx);
}

export async function disconnect(ctx, id) {
  await ctx.accountSecrets.delete(secretOf(knownProvider(id).id));
  return connections(ctx);
}
