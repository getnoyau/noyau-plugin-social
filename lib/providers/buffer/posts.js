// Posts Buffer holds, read as rarely as possible: the last answer is kept, and asked again only when something can have changed.
import { exclusive } from "../../queue.js";
import { clean, https } from "./api.js";
import { refreshedAt } from "./channels.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const LISTS = "buffer.lists";
const RESULTS = "buffer.results";
const LIST_MS = HOUR;
const LISTS_MAX = 6;
const RESULTS_MAX = 400;
const GONE_MS = DAY;
const PAGES_MAX = 5;
// Buffer refuses a request with more than 30 named parts.
const AT_ONCE = 25;
export const FIELDS = "id status text dueAt sentAt externalLink channelId schedulingType notificationStatus createdAt error { message } assets { id source mimeType type }";
const STATUS = { draft: "draft", needs_approval: "approval", scheduled: "scheduled", sending: "publishing", sent: "published", error: "failed" };
const RESULT = { published: "published", failed: "failed", publishing: "publishing" };
// Several networks, one post: the first of these found is its state.
const ORDER = ["draft", "approval", "publishing", "scheduled", "failed", "published"];

// A reminder that was sent is not a post: somebody still has to publish it.
export const statusOf = (node) => (node.status === "sent" && node.schedulingType === "notification" && node.notificationStatus !== "markedAsPublished" ? "publishing" : STATUS[node.status] || "scheduled");
const settled = (node) => ["published", "failed"].includes(statusOf(node));
export const idsOf = (remoteId) => String(remoteId || "").split(".").filter(Boolean);

// Whether an answer read at `at` still holds. Once the time of a post has come, the wait between two readings grows with the delay.
function holds(node, at, now) {
  if (!node) return now - at < GONE_MS;
  if (settled(node)) return true;
  const due = Date.parse(node.dueAt);
  if (!(due <= now)) return now - at < LIST_MS;
  return at >= due && now - at < Math.max(MINUTE, (at - due) / 3);
}

const mediaOf = ({ assets = [] }) => assets.filter(({ source }) => https(source)).map(({ type, mimeType, source }) => ({ type: mimeType === "image/gif" ? "gif" : type, url: source }));

// One post of this plugin is one Buffer post for each account: their ids, joined, are its id.
export function combine(nodes, networkOf) {
  if (!nodes.length) return null;
  const states = nodes.map(statusOf);
  const status = states.includes("scheduled") && states.includes("published") ? "publishing" : ORDER.find((name) => states.includes(name));
  const [first] = nodes;
  return {
    remoteId: nodes.map(({ id }) => id).join("."), ownId: null, status, text: first.text || "", at: first.dueAt || first.sentAt || null, media: mediaOf(first),
    results: nodes.map((node, index) => ({ link: node.channelId, network: networkOf(node.channelId), status: RESULT[states[index]] || "pending", url: https(node.externalLink), error: states[index] === "failed" ? clean(node.error?.message) || null : null })).filter(({ network }) => network),
  };
}

export function postsOf(ctx, ask) {
  const change = (key, work) => exclusive(key, async () => ctx.storage.set(key, work((await ctx.storage.get(key)) || {})));

  // Newer states of posts already in a kept list take the place of the older ones there.
  async function remember(nodes, now = Date.now()) {
    if (!nodes.size) return;
    await change(RESULTS, (saved) => Object.fromEntries(Object.entries({ ...saved, ...Object.fromEntries([...nodes].map(([id, node]) => [id, { at: now, node }])) }).sort(([, a], [, b]) => b.at - a.at).slice(0, RESULTS_MAX)));
    await change(LISTS, ({ version = 0, items = [] }) => ({ version, items: items.map((list) => ({ ...list, nodes: list.nodes.map((node) => nodes.get(node.id) || node) })) }));
  }

  // The posts by id, as a Map; null when Buffer no longer has one. `force`: what is about to be changed is never taken from memory.
  async function byId(ids, { force = false } = {}) {
    const now = Date.now();
    const saved = (await ctx.storage.get(RESULTS)) || {};
    const found = new Map();
    for (const id of ids) if (!force && saved[id] && holds(saved[id].node, saved[id].at, now)) found.set(id, saved[id].node);
    const fresh = new Map();
    let asked = ids.filter((id) => !found.has(id));
    while (asked.length) {
      const part = asked.slice(0, AT_ONCE);
      const { data, missing } = await ask(`query(${part.map((_, index) => `$p${index}: PostId!`).join(", ")}) { ${part.map((_, index) => `p${index}: post(input: { id: $p${index} }) { ${FIELDS} }`).join(" ")} }`,
        Object.fromEntries(part.map((id, index) => [`p${index}`, id])), { needs: "posts:read", urgent: force });
      const gone = new Set(missing.map((name) => part[Number(String(name).slice(1))]));
      part.forEach((id, index) => { if (data[`p${index}`]) fresh.set(id, data[`p${index}`]); else if (gone.has(id) || !missing.length) fresh.set(id, null); });
      // One unknown post empties the whole answer: the others are asked again without it.
      asked = asked.filter((id) => !fresh.has(id));
    }
    await remember(fresh, now);
    return new Map([...found, ...fresh]);
  }

  async function pages(groups, filter) {
    const nodes = [];
    let open = groups.map(([organizationId, channelIds]) => ({ organizationId, channelIds, after: null }));
    for (let page = 0; open.length && page < PAGES_MAX; page += 1) {
      const { data } = await ask(`query(${open.map((_, index) => `$i${index}: PostsInput!, $a${index}: String`).join(", ")}) { ${open.map((_, index) => `l${index}: posts(first: 100, after: $a${index}, input: $i${index}) { edges { node { ${filter.fields || FIELDS} } } pageInfo { hasNextPage endCursor } }`).join(" ")} }`,
        Object.fromEntries(open.flatMap(({ organizationId, channelIds, after }, index) => [[`i${index}`, { organizationId, filter: { channelIds, ...filter.where }, sort: [{ field: filter.sort || "dueAt", direction: "desc" }] }], [`a${index}`, after]])), { needs: filter.needs || "posts:read" });
      open = open.flatMap((item, index) => {
        const reply = data[`l${index}`];
        nodes.push(...(reply?.edges || []).map(({ node }) => node));
        return reply?.pageInfo?.hasNextPage ? [{ ...item, after: reply.pageInfo.endCursor }] : [];
      });
    }
    return nodes;
  }

  return {
    byId, pages,
    // What was just written. The kept lists no longer hold: one of them may miss a post, or show it on its old day.
    async changed(nodes) {
      await change(LISTS, ({ version = 0 }) => ({ version: version + 1, items: [] }));
      await remember(nodes);
    },
    // Every post of these channels in a period of whole days, so that two looks at the same days are one request.
    async between(groups, from, to) {
      const start = new Date(Math.floor(Date.parse(from) / DAY) * DAY).toISOString();
      const end = new Date(Math.ceil(Date.parse(to) / DAY) * DAY).toISOString();
      const name = JSON.stringify([groups.map(([id, channels]) => [id, [...channels].sort()]).sort(), start, end]);
      const now = Date.now();
      const { version = 0, items = [] } = (await ctx.storage.get(LISTS)) || {};
      const kept = items.find((list) => list.name === name);
      const inside = (nodes) => nodes.filter(({ dueAt, sentAt }) => { const at = dueAt || sentAt; return at && Date.parse(at) >= Date.parse(from) && Date.parse(at) <= Date.parse(to); });
      const asked = await refreshedAt(ctx) > (kept?.at || 0) && now - (kept?.at || 0) > MINUTE;
      if (kept && !asked && now - kept.at < LIST_MS && kept.nodes.every((node) => holds(node, kept.at, now))) return inside(kept.nodes);
      let nodes;
      try { nodes = await pages(groups, { where: { status: ["scheduled", "sending", "sent", "error", "needs_approval"], dueAt: { start, end } } }); }
      catch (failure) { if (kept) failure.known = inside(kept.nodes); throw failure; }
      await change(LISTS, (saved) => ({ version: saved.version || 0, items: (saved.version || 0) === version ? [{ name, at: now, nodes }, ...(saved.items || []).filter((list) => list.name !== name)].slice(0, LISTS_MAX) : saved.items || [] }));
      return inside(nodes);
    },
  };
}
