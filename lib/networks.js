// The supported networks: their hosts, how a profile link is written, and their name in the Zernio API.
const segment = (pattern, reserved = []) => (parts) => (parts.length === 1 && pattern.test(parts[0]) && !reserved.includes(parts[0].toLowerCase()) ? parts[0] : null);

export const NETWORKS = {
  instagram: {
    label: "Instagram", zernio: "instagram", hosts: ["instagram.com"],
    handle: /^[\w.]{1,30}$/,
    parse: segment(/^[\w.]{1,30}$/, ["p", "reel", "reels", "explore", "stories", "accounts", "about", "developer", "direct", "tv"]),
    url: (handle) => `https://www.instagram.com/${handle}/`,
  },
  tiktok: {
    label: "TikTok", zernio: "tiktok", hosts: ["tiktok.com"],
    handle: /^[\w.]{2,24}$/,
    parse: (parts) => (parts.length === 1 && /^@[\w.]{2,24}$/.test(parts[0]) ? parts[0].slice(1) : null),
    url: (handle) => `https://www.tiktok.com/@${handle}`,
  },
  x: {
    label: "X", zernio: "twitter", hosts: ["x.com", "twitter.com"],
    handle: /^\w{1,15}$/,
    parse: segment(/^\w{1,15}$/, ["i", "home", "share", "intent", "search", "explore", "hashtag", "login", "signup", "settings", "messages", "notifications", "tos", "privacy", "about", "jobs", "widgets", "oauth"]),
    url: (handle) => `https://x.com/${handle}`,
  },
  youtube: {
    label: "YouTube", zernio: "youtube", hosts: ["youtube.com"],
    handle: /^(?:channel\/UC[\w-]{22}|(?:c|user)\/[\w.%-]{1,100}|[\w.-]{3,30})$/,
    parse(parts) {
      if (parts.length === 1 && /^@[\w.-]{3,30}$/.test(parts[0])) return parts[0].slice(1);
      return parts.length === 2 && /^(?:channel\/UC[\w-]{22}|(?:c|user)\/[\w.%-]{1,100})$/.test(parts.join("/")) ? parts.join("/") : null;
    },
    url: (handle) => `https://www.youtube.com/${handle.includes("/") ? handle : `@${handle}`}`,
  },
  facebook: {
    label: "Facebook", zernio: "facebook", hosts: ["facebook.com", "fb.com"],
    handle: /^[\w.-]{2,75}$/,
    parse: segment(/^[\w.-]{2,75}$/, ["sharer", "sharer.php", "share", "share.php", "dialog", "plugins", "tr", "groups", "events", "pages", "login", "login.php", "help", "policies", "privacy", "profile.php", "watch", "marketplace", "business", "gaming", "legal", "v2.0"]),
    url: (handle) => `https://www.facebook.com/${handle}`,
  },
  linkedin: {
    label: "LinkedIn", zernio: "linkedin", hosts: ["linkedin.com"],
    handle: /^(?:company|in|school|showcase)\/[\w%-]{2,100}$/,
    parse: (parts) => (parts.length === 2 && /^(?:company|in|school|showcase)\/[\w%-]{2,100}$/.test(parts.join("/")) ? parts.join("/") : null),
    url: (handle) => `https://www.linkedin.com/${handle}/`,
  },
  threads: {
    label: "Threads", zernio: "threads", hosts: ["threads.com", "threads.net"],
    handle: /^[\w.]{1,30}$/,
    parse: (parts) => (parts.length === 1 && /^@[\w.]{1,30}$/.test(parts[0]) ? parts[0].slice(1) : null),
    url: (handle) => `https://www.threads.com/@${handle}`,
  },
  telegram: {
    label: "Telegram", zernio: "telegram", hosts: ["t.me", "telegram.me"],
    handle: /^[a-z]\w{3,31}$/i,
    parse(parts) {
      const names = parts[0] === "s" ? parts.slice(1) : parts;
      return names.length === 1 && /^[a-z]\w{3,31}$/i.test(names[0]) && !["share", "joinchat", "addstickers", "proxy", "socks", "iv"].includes(names[0].toLowerCase()) ? names[0] : null;
    },
    url: (handle) => `https://t.me/${handle}`,
  },
};

export const NETWORK_IDS = Object.keys(NETWORKS);
export const ALL_HOSTS = Object.values(NETWORKS).flatMap(({ hosts }) => hosts);
const BY_ZERNIO = new Map(NETWORK_IDS.map((id) => [NETWORKS[id].zernio, id]));
export const networkOfZernio = (platform) => BY_ZERNIO.get(platform) || null;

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
  return NETWORKS[network]?.handle.test(handle) ? handle : null;
}

export const sameHandle = (a, b) => a.toLowerCase().replace(/^(?:company|in|school|showcase|c|user|channel)\//, "") === b.toLowerCase().replace(/^(?:company|in|school|showcase|c|user|channel)\//, "");
