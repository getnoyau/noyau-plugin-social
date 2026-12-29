// The channels of a Buffer account, read twice a day at most: every page that lists the accounts asks for them.
import { parseProfile } from "../../networks.js";
import { forgetUsage, setPlan } from "./budget.js";

const KEY = "buffer.channels";
const OTHERS = ["buffer.lists", "buffer.results", "buffer.files", "buffer.sent", "buffer.figures"];
const KEPT_MS = 12 * 3_600_000;
const SOON_MS = 60_000;
// A free plan holds ten scheduled posts for each channel.
const FREE_QUEUE = 10;
const NETWORK = { instagram: "instagram", tiktok: "tiktok", twitter: "x", youtube: "youtube", facebook: "facebook", linkedin: "linkedin", threads: "threads" };
export const NETWORKS = Object.values(NETWORK);
const ORGANIZATIONS = "account { organizations { id name limits { scheduledPosts } } }";
const CHANNELS = "{ id name displayName service type externalLink isDisconnected isLocked isQueuePaused }";

// When the user last pressed Refresh: what was read before that is old.
export const refreshedAt = async (ctx) => (await ctx.storage.get("refreshed"))?.at || 0;

// Only the address says which account it is: two channels can have the same name. Without one, the channel keeps Buffer's id and the person says which account it is.
function handleOf({ id, externalLink }, network) {
  const linked = parseProfile(externalLink || "");
  return linked?.network === network ? { handle: linked.handle } : { handle: id, unknown: true };
}

const channelOf = (item, organization) => {
  const network = NETWORK[item.service];
  return network ? [{
    id: item.id, network, organization, ...handleOf(item, network), name: item.displayName || item.name || "", locked: item.isLocked === true, paused: item.isQueuePaused === true, lost: item.isDisconnected === true,
    // These two kinds only get a reminder on the owner's phone: Buffer cannot publish there by itself.
    reminder: (network === "instagram" && item.type === "profile") || (network === "facebook" && item.type === "group"),
  }] : [];
};

async function load(ask, known) {
  const query = (ids, account) => ask(`query(${ids.map((_, index) => `$o${index}: OrganizationId!`).join(", ")}) { ${account ? ORGANIZATIONS : ""} ${ids.map((_, index) => `c${index}: channels(input: { organizationId: $o${index} }) ${CHANNELS}`).join(" ")} }`.replace("query()", "query"),
    Object.fromEntries(ids.map((id, index) => [`o${index}`, id])), { needs: "account:read", urgent: true });
  const channels = new Map();
  const keep = (ids, data) => ids.forEach((id, index) => { if (data[`c${index}`]) channels.set(id, data[`c${index}`]); });
  // The organizations already known are asked in the same request.
  const { data } = await query(known, true);
  const organizations = (data.account?.organizations || []).map(({ id, name, limits }) => ({ id, name, queue: limits?.scheduledPosts || null }));
  keep(known, data);
  const others = organizations.map(({ id }) => id).filter((id) => !channels.has(id));
  if (others.length) keep(others, (await query(others, false)).data);
  return { organizations, all: organizations.flatMap(({ id }) => (channels.get(id) || []).flatMap((item) => channelOf(item, id))), count: Math.max(0, ...organizations.map(({ id }) => (channels.get(id) || []).filter(({ isLocked }) => !isLocked).length)) };
}

export function channelsOf(ctx, ask) {
  async function read({ after = 0 } = {}) {
    const kept = await ctx.storage.get(KEY);
    // A list read by Social 0.9.0 or older can hold a channel's name in place of its handle: read again.
    const saved = kept?.exact ? kept : null;
    const now = Date.now();
    const old = !saved || now - saved.at > KEPT_MS || (Math.max(after, await refreshedAt(ctx)) > saved.at && now - saved.at > SOON_MS);
    if (!old) return saved;
    let fresh;
    try { fresh = await load(ask, (kept?.organizations || []).map(({ id }) => id)); }
    catch (failure) { if (saved && ["busy", "down"].includes(failure.code)) return saved; throw failure; }
    const { count, ...found } = fresh;
    const next = { at: now, exact: true, ...found };
    await ctx.storage.set(KEY, next);
    await setPlan(ctx, { free: !found.organizations.some(({ queue }) => queue > FREE_QUEUE), channels: count });
    return next;
  }
  return {
    read,
    // A new key: read everything again, and drop what belonged to another Buffer account. The same account keeps its count of requests.
    async verify() {
      const saved = await ctx.storage.get(KEY);
      const { count, ...found } = await load(ask, []);
      const same = saved?.organizations.some(({ id }) => found.organizations.some((item) => item.id === id));
      if (!same) { await forgetUsage(ctx); await Promise.all(OTHERS.map((name) => ctx.storage.delete(name))); }
      await ctx.storage.set(KEY, { at: Date.now(), exact: true, ...found });
      await setPlan(ctx, { free: !found.organizations.some(({ queue }) => queue > FREE_QUEUE), channels: count });
    },
    accounts: async () => {
      const { all, organizations } = await read();
      const names = new Map(organizations.map(({ id, name }) => [id, name]));
      return all.map(({ id, network, handle, unknown, name, organization, lost, locked }) => ({ id, network, handle, ...(unknown ? { unknown } : {}), name, group: organizations.length > 1 ? names.get(organization) : null, followers: null, lost: lost || locked }));
    },
  };
}
