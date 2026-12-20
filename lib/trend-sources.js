// Public posts of a niche, read from places that allow it. Every item keeps its address, its author and its date.
import { fail } from "./errors.js";
import { tagsOf } from "./audit-figures.js";
import { line } from "./insights.js";
import { NETWORKS, parseProfile } from "./networks.js";

const TEXT_MAX = 300;
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”" };
const decode = (text) => text.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (all, name) => {
  if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? all;
  const code = Number.parseInt(name.slice(/^#x/i.test(name) ? 2 : 1), /^#x/i.test(name) ? 16 : 10);
  return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
});
// `</p>` and `<br>` separate words, other tags do not: "#<span>piano</span>" stays one hashtag.
export const plain = (html) => decode(String(html || "").replace(/<(?:br|\/p|\/div|\/li)\b[^>]*>/gi, " ").replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();

const https = (url) => { try { return new URL(url).protocol === "https:" ? new URL(url).href : null; } catch { return null; } };
const dated = (value) => { const time = Date.parse(value); return Number.isFinite(time) ? new Date(time).toISOString() : null; };
function item({ source, by, text, at, url, score = null, format = "text", tags = null }) {
  const clean = line(text, TEXT_MAX);
  const [link, date] = [https(url), dated(at)];
  return clean && link && date ? [{ source, by: line(by, 80), text: clean, at: date, url: link, score, format, tags: (tags || tagsOf(text)).slice(0, 12) }] : [];
}
const json = (text) => { try { return JSON.parse(text); } catch { throw fail("It did not answer correctly.", 502); } };
const tagged = (names) => [...new Set(names.filter(Boolean).map((name) => `#${String(name).toLowerCase()}`))];

const BLUESKY_FORMATS = [["video", /video/], ["image", /images/], ["link", /external/]];
function blueskyPost({ uri, author, record = {}, embed, labels = [], likeCount = 0, repostCount = 0, replyCount = 0 }) {
  if (labels.length) return [];
  const kind = `${embed?.$type || ""} ${embed?.media?.$type || ""}`;
  const tags = (record.facets || []).flatMap(({ features = [] }) => features.map(({ tag }) => tag));
  return item({ source: "Bluesky", by: `@${author.handle}`, text: record.text, at: record.createdAt, url: `https://bsky.app/profile/${author.handle}/post/${uri.split("/").at(-1)}`, score: likeCount + repostCount + replyCount, format: BLUESKY_FORMATS.find(([, pattern]) => pattern.test(kind))?.[0] || "text", tags: tagged([...tags, ...tagsOf(record.text).map((tag) => tag.slice(1))]) });
}

function mastodonPost({ account, content, created_at: at, url, sensitive, media_attachments: media = [], card, tags = [], favourites_count: likes = 0, reblogs_count: shares = 0, replies_count: replies = 0 }) {
  if (sensitive) return [];
  const format = media.length ? (/video|gifv/.test(media[0].type) ? "video" : media.length > 1 ? "carousel" : "image") : card ? "link" : "text";
  return item({ source: "Mastodon", by: `@${account.acct}`, text: plain(content), at, url, score: likes + shares + replies, format, tags: tagged(tags.map(({ name }) => name)) });
}

const lemmyPost = ({ post, community, counts }) => (post.nsfw || post.removed || post.deleted ? [] : item({ source: "Lemmy", by: community.title || community.name, text: post.name, at: post.published, url: post.ap_id, score: counts.score + counts.comments, format: post.url ? "link" : "text" }));

export const tagOf = (topic) => topic.toLowerCase().replace(/[^\p{L}\p{N}_]/gu, "");

// Addresses read for a topic. `read` gets the text of the page.
export const searches = (topic, { since, language }) => [
  { source: "Bluesky", url: `https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?${new URLSearchParams({ q: topic, sort: "top", limit: 30, since, ...(language ? { lang: language } : {}) })}`, read: (text) => (json(text).posts || []).flatMap(blueskyPost) },
  { source: "Mastodon", url: `https://mastodon.social/api/v1/timelines/tag/${encodeURIComponent(tagOf(topic))}?limit=40`, read: (text) => json(text).filter((post) => !language || !post.language || post.language === language).flatMap(mastodonPost) },
  { source: "Lemmy", url: `https://lemmy.world/api/v3/search?${new URLSearchParams({ q: topic, type_: "Posts", sort: "TopWeek", limit: 15 })}`, read: (text) => (json(text).posts || []).flatMap(lemmyPost) },
];

// How often a hashtag was used on each of the last seven days.
const history = ({ name, url, history: days = [] }) => ({ tag: `#${name.toLowerCase()}`, url: https(url), days: days.map(({ day, uses, accounts }) => ({ at: new Date(Number(day) * 1000).toISOString(), uses: Number(uses) || 0, accounts: Number(accounts) || 0 })) });
export const tagSearch = (topic) => ({ source: "Mastodon", url: `https://mastodon.social/api/v2/search?${new URLSearchParams({ q: topic, type: "hashtags", limit: 10 })}`, read: (text) => (json(text).hashtags || []).map(history) });
export const tagHistory = (tag) => ({ source: "Mastodon", url: `https://mastodon.social/api/v1/tags/${encodeURIComponent(tag.slice(1))}`, read: (text) => [history(json(text))] });

const VIEWS = { K: 1000, M: 1_000_000 };
function telegramPosts(text, name) {
  return text.split("tgme_widget_message_wrap").slice(1).flatMap((block) => {
    const id = /data-post="([\w/]+)"/.exec(block)?.[1];
    const [, amount, unit] = /tgme_widget_message_views">([\d.]+)([KM]?)</.exec(block) || [];
    const body = /tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/.exec(block)?.[1];
    if (!id || !body) return [];
    return item({ source: "Telegram", by: name, text: plain(body), at: /<time[^>]*datetime="([^"]+)"/.exec(block)?.[1], url: `https://t.me/${id}`, score: amount ? Math.round(Number(amount) * (VIEWS[unit] || 1)) : null, format: /message_video/.test(block) ? "video" : /message_photo/.test(block) ? "image" : "text" });
  });
}

const part = (block, names) => { for (const name of names) { const found = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(block)?.[1]; if (found) return found.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim(); } return ""; };
const isFeed = (text) => /<(?:rss|feed|rdf:RDF)[\s>]/i.test(text.slice(0, 2000));
function feedPosts(text, name) {
  return [...text.matchAll(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi)].flatMap(([block]) => {
    const link = part(block, ["link"]) || /<link[^>]*\bhref="([^"]+)"/i.exec(block)?.[1] || "";
    // Titles are often encoded twice: once for XML, once for HTML.
    return item({ source: "Website", by: name, text: plain(decode(part(block, ["title"]))), at: part(block, ["pubDate", "published", "updated", "dc:date"]), url: decode(link), format: "link" });
  });
}

const BLUESKY = /^@?((?:[a-z\d-]+\.)+[a-z]{2,})$/i;
const NEED = "Enter a Telegram channel, a Bluesky account, or the address of a site or feed.";

// Where the recent posts of a followed account are: { kind, name, url, page }. Networks that keep their pages closed are refused.
export function followFrom(input) {
  const text = String(input || "").trim().slice(0, 300);
  if (!text) throw fail(NEED, 400, "follow");
  const profile = parseProfile(text);
  if (profile?.network === "telegram") return { kind: "telegram", name: `@${profile.handle}`, url: `https://t.me/s/${profile.handle}`, page: `https://t.me/${profile.handle}` };
  const closed = Object.values(NETWORKS).find(({ hosts }) => hosts.some((host) => new RegExp(`^(?:https?://)?(?:[\\w-]+\\.)*${host.replace(".", "\\.")}(?:/|$)`, "i").test(text)));
  if (closed) throw fail(`${closed.label} does not let its public pages be read. Follow this account through its Telegram channel, Bluesky account or site.`, 400, "follow");
  const handle = /^(?:https:\/\/)?bsky\.app\/profile\/([\w.:-]+)/i.exec(text)?.[1] || ((text.startsWith("@") || /\.bsky\.social$/i.test(text)) && BLUESKY.exec(text)?.[1]);
  if (handle) return { kind: "bluesky", name: `@${handle.toLowerCase()}`, url: `https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?${new URLSearchParams({ actor: handle.toLowerCase(), limit: 20, filter: "posts_no_replies" })}`, page: `https://bsky.app/profile/${handle.toLowerCase()}` };
  let url;
  try { url = new URL(/^https?:\/\//i.test(text) ? text.replace(/^http:/i, "https:") : `https://${text}`); } catch { throw fail(NEED, 400, "follow"); }
  if (!url.hostname.includes(".") || url.username) throw fail(NEED, 400, "follow");
  return { kind: "site", name: url.hostname.replace(/^www\./, ""), url: url.href, page: url.origin };
}

export function followedPosts({ kind, name }, text) {
  if (kind === "telegram") return telegramPosts(text, name);
  // Reposts belong to somebody else.
  if (kind === "bluesky") return (json(text).feed || []).filter(({ reason }) => !reason).flatMap(({ post }) => blueskyPost(post));
  return feedPosts(text, name);
}

// A site is followed through its feed: the address given, or the one its page announces. `read(url)` → { status, url, text }.
export async function settleFollow(read, follow) {
  const open = async (url) => { const page = await read(url); if (page.status !== 200) throw fail(`${follow.name} cannot be read (${page.status}). Check its address.`, 400, "follow"); return page; };
  let page = await open(follow.url);
  let settled = follow;
  if (follow.kind === "site" && !isFeed(page.text)) {
    const tag = (page.text.match(/<link\b[^>]*>/gi) || []).find((value) => /rel=["']?alternate/i.test(value) && /application\/(?:rss|atom)\+xml/i.test(value));
    const href = tag && /href=["']?([^"'\s>]+)/i.exec(tag)?.[1];
    if (!href) throw fail(`${follow.name} has no news feed to follow. Give the address of its feed, or another account.`, 400, "follow");
    settled = { ...follow, url: new URL(decode(href), page.url || follow.url).href };
    page = await open(settled.url);
  }
  if (!followedPosts(settled, page.text).length) throw fail(`No public post was found for ${follow.name}. Check its name.`, 400, "follow");
  return settled;
}
