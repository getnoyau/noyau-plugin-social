// Whether a key can publish on an account. Meta gives reading and publishing as two rights, so one key can have the first alone.
// true, false, or null while the service has not said it: "not known yet", never "no".
const KEPT_MS = 12 * 3_600_000;
const AGAIN_MS = 60_000;

const keyOf = (service) => `${service}.publishes`;
export const savedRights = async (ctx, service) => (await ctx.storage.get(keyOf(service))) || {};
export const forgetRights = (ctx, service) => ctx.storage.delete(keyOf(service));

// `read(id)` answers for one account. A failure is "not known", and is asked again a minute later.
export async function publishRights(ctx, service, ids, read, now = Date.now()) {
  const saved = await savedRights(ctx, service);
  const refreshedAt = (await ctx.storage.get("refreshed"))?.at || 0;
  const isOld = (entry) => !entry || now - entry.at > (entry.value === null || refreshedAt > entry.at ? AGAIN_MS : KEPT_MS);
  const fresh = await Promise.all(ids.filter((id) => isOld(saved[id])).map(async (id) => {
    const value = await read(id).catch((failure) => { if (!failure.statusCode) throw failure; return null; });
    return [id, { at: now, value }];
  }));
  const rights = Object.fromEntries([...ids.filter((id) => saved[id]).map((id) => [id, saved[id]]), ...fresh]);
  if (fresh.length) await ctx.storage.set(keyOf(service), rights);
  return new Map(ids.map((id) => [id, rights[id].value]));
}
