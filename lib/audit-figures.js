// What worked among the published posts. Pure functions: no storage, no network.
const DAY = 86_400_000;
export const RANKED = 20;
export const BLOCK_HOURS = 4;
// Figures of a post still grow during its first two days: it is shown, but not counted in the habits.
const SETTLED_MS = 2 * DAY;
const ENOUGH = 3;
const TAGS = 12;
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const median = (values) => {
  const sorted = values.filter((value) => value !== null && value !== undefined).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

export const tagsOf = (text) => [...new Set([...String(text || "").matchAll(/(?:^|[^\p{L}\p{N}_&/])#([\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*)/gu)].map(([, tag]) => `#${tag.toLowerCase()}`))];

// Local weekday and hour of a time in the reader's zone.
export function localTime(at, zone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(at)).map(({ type, value }) => [type, value]));
  return { weekday: parts.weekday, hour: Number(parts.hour) };
}
export const slotOf = (at, zone) => { const { weekday, hour } = localTime(at, zone); return { weekday, block: Math.floor(hour / BLOCK_HOURS) }; };
const two = (value) => String(value).padStart(2, "0");
export const blockLabel = (block) => `${two(block * BLOCK_HOURS)}:00–${two((block + 1) * BLOCK_HOURS)}:00`;

function measured(posts, now) {
  const rated = posts.map((post) => {
    const parts = ["likes", "comments", "shares", "saves"].map((name) => post[name]).filter((value) => typeof value === "number");
    const interactions = parts.length ? parts.reduce((sum, value) => sum + value, 0) : null;
    // What the rate is divided by, and its name: views first, the people reached only without views.
    const audienceName = post.views ? "views" : post.reach ? "reach" : null;
    const audience = audienceName && post[audienceName];
    return { ...post, interactions, audience, audienceName, rate: interactions !== null && audience ? interactions / audience : null, fresh: now - Date.parse(post.at) < SETTLED_MS, tags: tagsOf(post.text) };
  });
  // Networks do not have the same rates: each post is also compared with the usual post of its own account.
  const usual = new Map();
  for (const account of new Set(rated.map((post) => post.account))) {
    const own = rated.filter((post) => post.account === account && !post.fresh && post.rate !== null);
    usual.set(account, own.length >= ENOUGH ? median(own.map(({ rate }) => rate)) : null);
  }
  return rated.map((post) => ({ ...post, usual: post.rate !== null && usual.get(post.account) ? post.rate / usual.get(post.account) : null }));
}

const group = (posts) => ({ posts: posts.length, rate: median(posts.map(({ rate }) => rate)), usual: median(posts.map(({ usual }) => usual)), audience: median(posts.map(({ audience }) => audience)), enough: posts.length >= ENOUGH });
const strength = (item) => item.usual ?? item.rate ?? -1;
const strongest = (a, b) => Number(b.enough) - Number(a.enough) || strength(b) - strength(a);

function groupsOf(posts, keysOf) {
  const groups = new Map();
  for (const post of posts) for (const key of keysOf(post)) groups.set(key, [...(groups.get(key) || []), post]);
  return [...groups];
}

export function figuresOf(posts, { network = null, zone = "UTC", now = Date.now() } = {}) {
  const all = measured(posts, now).filter((post) => !network || post.network === network).sort((a, b) => b.at.localeCompare(a.at));
  const settled = all.filter((post) => !post.fresh && post.rate !== null);
  return {
    total: all.length, counted: settled.length, rate: median(settled.map(({ rate }) => rate)),
    posts: all.slice(0, RANKED).map((post) => ({ ...post, ...localTime(post.at, zone) })),
    formats: groupsOf(settled, ({ format }) => [format]).map(([format, items]) => ({ format, ...group(items) })).sort(strongest),
    slots: groupsOf(settled, ({ at }) => { const { weekday, block } = slotOf(at, zone); return [`${weekday} ${block}`]; }).map(([key, items]) => { const [weekday, block] = key.split(" "); return { weekday, block: Number(block), ...group(items) }; }).sort(strongest),
    tags: groupsOf(settled, ({ tags }) => tags).map(([tag, items]) => ({ tag, ...group(items) })).filter((item) => item.posts > 1).sort(strongest).slice(0, TAGS),
  };
}
