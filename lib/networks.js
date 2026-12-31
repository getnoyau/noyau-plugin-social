// The supported networks: their hosts and how a profile link is written.
const segment = (pattern, reserved = []) => (parts) => (parts.length === 1 && pattern.test(parts[0]) && !reserved.includes(parts[0].toLowerCase()) ? parts[0] : null);

const LINKEDIN = /^(?:company|in|school|showcase)\/[\p{L}\p{M}\p{N}_-]{2,100}$/u;
// One form for a handle typed, pasted as a link or written by the agents: "zo%C3%A9" and "zoé" are the same page.
export const decoded = (handle) => { let text = String(handle); try { text = decodeURIComponent(text); } catch { /* kept as typed */ } return text.normalize("NFC"); };

export const NETWORKS = {
  instagram: {
    label: "Instagram", hosts: ["instagram.com"],
    handle: /^[\w.]{1,30}$/,
    parse: segment(/^[\w.]{1,30}$/, ["p", "reel", "reels", "explore", "stories", "accounts", "about", "developer", "direct", "tv"]),
    url: (handle) => `https://www.instagram.com/${handle}/`,
  },
  tiktok: {
    label: "TikTok", hosts: ["tiktok.com"],
    handle: /^[\w.]{2,24}$/,
    parse: (parts) => (parts.length === 1 && /^@[\w.]{2,24}$/.test(parts[0]) ? parts[0].slice(1) : null),
    url: (handle) => `https://www.tiktok.com/@${handle}`,
  },
  x: {
    label: "X", hosts: ["x.com", "twitter.com"],
    handle: /^\w{1,15}$/,
    parse: segment(/^\w{1,15}$/, ["i", "home", "share", "intent", "search", "explore", "hashtag", "login", "signup", "settings", "messages", "notifications", "tos", "privacy", "about", "jobs", "widgets", "oauth"]),
    url: (handle) => `https://x.com/${handle}`,
  },
  youtube: {
    label: "YouTube", hosts: ["youtube.com"],
    handle: /^(?:channel\/UC[\w-]{22}|(?:c|user)\/[\w.%-]{1,100}|[\w.-]{3,30})$/,
    parse(parts) {
      if (parts.length === 1 && /^@[\w.-]{3,30}$/.test(parts[0])) return parts[0].slice(1);
      return parts.length === 2 && /^(?:channel\/UC[\w-]{22}|(?:c|user)\/[\w.%-]{1,100})$/.test(parts.join("/")) ? parts.join("/") : null;
    },
    url: (handle) => `https://www.youtube.com/${handle.includes("/") ? handle : `@${handle}`}`,
  },
  facebook: {
    label: "Facebook", hosts: ["facebook.com", "fb.com"],
    handle: /^[\w.-]{2,75}$/,
    parse: segment(/^[\w.-]{2,75}$/, ["sharer", "sharer.php", "share", "share.php", "dialog", "plugins", "tr", "groups", "events", "pages", "login", "login.php", "help", "policies", "privacy", "profile.php", "watch", "marketplace", "business", "gaming", "legal", "v2.0"]),
    url: (handle) => `https://www.facebook.com/${handle}`,
  },
  linkedin: {
    label: "LinkedIn", hosts: ["linkedin.com"],
    // Profile slugs can hold any letter, as LinkedIn shows them: "in/zoé-martin".
    handle: LINKEDIN,
    parse: (parts) => { const handle = decoded(parts.join("/")); return parts.length === 2 && LINKEDIN.test(handle) ? handle : null; },
    url: (handle) => `https://www.linkedin.com/${handle.split("/").map((part) => encodeURIComponent(decoded(part))).join("/")}/`,
  },
  threads: {
    label: "Threads", hosts: ["threads.com", "threads.net"],
    handle: /^[\w.]{1,30}$/,
    parse: (parts) => (parts.length === 1 && /^@[\w.]{1,30}$/.test(parts[0]) ? parts[0].slice(1) : null),
    url: (handle) => `https://www.threads.com/@${handle}`,
  },
  telegram: {
    label: "Telegram", hosts: ["t.me", "telegram.me"],
    handle: /^[a-z]\w{3,31}$/i,
    parse(parts) {
      const names = parts[0] === "s" ? parts.slice(1) : parts;
      return names.length === 1 && /^[a-z]\w{3,31}$/i.test(names[0]) && !["share", "joinchat", "addstickers", "proxy", "socks", "iv"].includes(names[0].toLowerCase()) ? names[0] : null;
    },
    url: (handle) => `https://t.me/${handle}`,
  },
  reddit: {
    label: "Reddit", hosts: ["reddit.com"],
    // Neither read nor published on by Social: its figures come from the person or the project's agents.
    byHand: "Reddit does not allow automatic reading",
    handle: /^u\/[\w-]{3,20}$/,
    parse: (parts) => (parts.length === 2 && ["u", "user"].includes(parts[0].toLowerCase()) && /^[\w-]{3,20}$/.test(parts[1]) ? `u/${parts[1]}` : null),
    url: (handle) => `https://www.reddit.com/user/${handle.slice(2)}/`,
  },
};

export const NETWORK_IDS = Object.keys(NETWORKS);
export const byHand = (network) => NETWORKS[network]?.byHand || null;
// The networks Social can read, itself or through a service.
export const READ_NETWORK_IDS = NETWORK_IDS.filter((id) => !byHand(id));
export const ALL_HOSTS = Object.values(NETWORKS).flatMap(({ hosts }) => hosts);

// { network, handle } of a profile link, or null for a post, a share button or any other page.
export function parseProfile(value) {
  let url;
  try { url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`); } catch { return null; }
  const host = url.hostname.toLowerCase();
  const network = NETWORK_IDS.find((id) => NETWORKS[id].hosts.some((name) => host === name || host.endsWith(`.${name}`)));
  if (!network) return null;
  const handle = NETWORKS[network].parse(url.pathname.split("/").filter(Boolean));
  return handle ? { network, handle } : null;
}

// The handle typed by the user for a network: "name", "@name" or the profile link. null when it cannot be one.
export function readHandle(network, input) {
  const text = String(input || "").trim();
  const linked = parseProfile(text);
  if (linked) return linked.network === network ? linked.handle : null;
  let handle = text.replace(/^@/, "");
  if (network === "linkedin" && handle && !handle.includes("/")) handle = `company/${handle}`;
  if (network === "linkedin") handle = decoded(handle);
  if (network === "reddit") handle = `u/${handle.replace(/^\/?u(?:ser)?\//i, "")}`;
  return NETWORKS[network]?.handle.test(handle) ? handle : null;
}

// How a handle is written: "company/atlas" and "in/atlas" are two pages, so the kind stays.
export const atHandle = (handle) => (handle.includes("/") ? decoded(handle) : `@${handle}`);

const bare = (handle) => decoded(handle).toLowerCase().replace(/^(?:company|in|school|showcase|c|u|user|channel)\//, "");
export const sameHandle = (a, b) => bare(a) === bare(b);
// "company/atlas" and "in/atlas" are two pages; a service often gives "atlas" alone.
const kindOf = (handle) => (handle.includes("/") ? handle.split("/")[0].toLowerCase() : null);
export const sameKind = (a, b) => !kindOf(a) || !kindOf(b) || kindOf(a) === kindOf(b);
