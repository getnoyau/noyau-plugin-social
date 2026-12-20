// A small Zernio API v2: two connected accounts, 31 days of figures, and posts that stay in memory. Nothing is published. Used by the unit and browser tests.
import { measuredPosts, SOUNDS, taggedPosts } from "./fake-insights.js";

export const KEY = "test-key-not-a-secret";
const DAY = 86_400_000;
const day = (time) => new Date(time).toISOString().slice(0, 10);

export const ACCOUNTS = [
  { id: "acc-instagram", platform: "instagram", profileId: "profile-1", username: "atlas.app", displayName: "Atlas", status: "connected", needsReconnection: false, followersCount: 1300 },
  { id: "acc-x", platform: "twitter", profileId: "profile-1", username: "atlas_hq", displayName: "Atlas HQ", status: "connected", needsReconnection: false, followersCount: 500 },
];

// Instagram gains 10 followers a day (1000 → 1300); X loses 5 a day and started at 650 (→ 500).
export function rowsFor(accountId, now, { days = 31, missing = [] } = {}) {
  const account = ACCOUNTS.find(({ id }) => id === accountId);
  if (!account) return [];
  return Array.from({ length: days }, (_, index) => {
    const back = days - 1 - index;
    const instagram = accountId === "acc-instagram";
    const recent = back < 7;
    return {
      back, date: day(now - back * DAY), accountId, platform: account.platform, profileId: account.profileId, username: account.username,
      metrics: instagram
        ? { followers: 1300 - back * 10, mediaCount: 40, videoCount: null, views: 1000, impressions: null, reach: 800, likes: recent ? 60 : 40, comments: 10, shares: 5, saves: 5 }
        : { followers: 500 + back * 5, tweetCount: 90, views: null, impressions: 500, reach: null, likes: 10, comments: 2, shares: 3, saves: null },
    };
  }).filter(({ back }) => !missing.includes(back)).map(({ back: _back, ...row }) => row);
}

const reply = (status, body) => ({ status, body });
const refuse = (status, code, message = "internal detail") => reply(status, { error: { code, message } });
const LIMITS = { twitter: 280, instagram: 2200 };
const FIELDS = ["content", "mediaItems", "platforms", "scheduledFor", "timezone", "isDraft", "publishNow", "externalId"];

function issuesOf({ content = "", mediaItems = [], platforms }) {
  return platforms.flatMap(({ platform }) => [
    ...(content.length > LIMITS[platform] ? [{ severity: "error", platform, code: null, message: `Text is over ${LIMITS[platform]} characters` }] : []),
    ...(platform === "instagram" && !mediaItems.length ? [{ severity: "error", platform, code: null, message: "Instagram posts require media content (images or videos)" }] : []),
  ]);
}

// `state.posts` holds what Zernio would hold; `state.published` what would have gone out for real: it must stay empty.
// `state.drop` loses the answer of the next write after doing it, `state.lose` before doing it.
function posts(method, path, query, headers, state, body) {
  state.posts ||= [];
  state.published ||= [];
  const now = state.now ?? Date.now();
  const id = /^\/posts\/([\w-]+)$/.exec(path)?.[1];
  const post = state.posts.find((item) => item.id === id);
  const wrong = method !== "GET" && body && (Object.keys(body).some((name) => !FIELDS.includes(name)) || (body.platforms || []).some(({ accountId }) => !(state.accounts || ACCOUNTS).some((item) => item.id === accountId)));
  if (wrong) return refuse(400, "invalid_field_value");
  if (path === "/posts/validations") { const issues = issuesOf(body); return reply(200, { valid: !issues.length, issues, destinations: [] }); }
  if (method !== "GET" && state.lose) { state.lose = false; return refuse(503, "unavailable"); }
  const save = (item) => {
    if (body.publishNow || (!item.isDraft && Date.parse(item.scheduledFor) <= now)) state.published.push(item.id);
    const { isDraft, publishNow, platforms, ...rest } = item;
    return { ...rest, status: isDraft ? "draft" : "scheduled", updatedAt: new Date(now).toISOString(), platforms: platforms.map(({ platform, accountId, platformOptions }) => ({ platform, accountId, platformOptions, status: "pending", publishedAt: null, platformPostUrl: null, error: null })) };
  };
  const answered = (status, result) => { if (!state.drop) return reply(status, structuredClone(result)); state.drop = false; return refuse(504, "timeout"); };
  if (path === "/posts" && method === "GET") {
    return state.posts.filter((item) => (!query.get("externalId") || item.externalId === query.get("externalId"))
      && (!query.get("accountId") || item.platforms.some(({ accountId }) => accountId === query.get("accountId")))
      && (!query.get("fromDate") || item.scheduledFor >= query.get("fromDate")) && (!query.get("toDate") || item.scheduledFor <= query.get("toDate")));
  }
  if (path === "/posts" && method === "POST") {
    const key = headers["idempotency-key"];
    if (!key) return refuse(400, "missing_required_field");
    const same = state.posts.find((item) => item.key === key);
    if (same) return reply(201, same);
    if (issuesOf(body).length) return refuse(400, "invalid_field_value");
    const created = { id: `post-${state.posts.length + 1}-${now.toString(36)}`, key, ...save(body) };
    state.posts.push(created);
    return answered(201, created);
  }
  if (!id) return refuse(404, "not_found");
  if (!post) return refuse(404, "post_not_found");
  if (method === "GET") return reply(200, post);
  if (post.status === "published" || (method === "PATCH" && post.status === "publishing")) return refuse(400, "invalid_resource_state");
  if (method === "DELETE") { state.posts.splice(state.posts.indexOf(post), 1); return answered(200, { deleted: true }); }
  if (method === "PATCH") { Object.assign(post, save({ ...post, ...body })); return answered(200, post); }
  return refuse(405, "method_not_allowed");
}

// Media uploads: one request up to 4.48 MB, or a file stored first at `uploadUrl`. `state.uploads` holds what arrived.
function uploads(method, path, headers, state, body) {
  state.uploads ||= [];
  const done = /^\/media\/uploads\/([\w-]+)\/complete$/.exec(path)?.[1];
  const entry = (name, more) => ({ id: `up-${state.uploads.length + 1}`, url: `${state.media || "https://media.zernio.com/temp"}/${state.uploads.length + 1}_${name}`, ...more });
  if (done) {
    const item = state.uploads.find(({ id }) => id === done);
    if (!item?.bytes) return refuse(404, "media_not_found");
    item.completed = true;
    return reply(200, { id: item.id, url: item.url, status: "completed" });
  }
  if (method !== "POST" || !headers["idempotency-key"]) return refuse(400, "missing_required_field");
  if (headers["content-type"] === "application/json") {
    const { filename, contentType, size } = JSON.parse(body);
    const item = entry(filename, { contentType, size, completed: false });
    state.uploads.push(item);
    return reply(201, { id: item.id, uploadUrl: `${state.storage || "https://store.r2.cloudflarestorage.com"}/${item.id}?X-Amz-Signature=abc123`, url: item.url, expiresIn: 3600 });
  }
  if (body.length > 4_480_000) return refuse(413, "payload_too_large");
  if (state.corrupt) return refuse(400, "media_empty_or_corrupt");
  const item = entry(decodeURIComponent(headers["x-filename"]), { bytes: body.length, completed: true, direct: true });
  state.uploads.push(item);
  return reply(201, { id: item.id, url: item.url, status: "completed" });
}

// The storage Zernio gives for large files: no API key there, only the signed address.
export function store(url, headers, state, body) {
  const item = state.uploads?.find(({ id }) => url.pathname.endsWith(`/${id}`));
  if (!item || headers.authorization || headers["content-type"] !== item.contentType || body.length !== item.size) return reply(403, {});
  item.bytes = body.length;
  return reply(200, {});
}

// Answers { status, body } for a request. `state` lets a test change the key, the accounts or force an error.
// `state.others` holds other Zernio accounts, each behind its own key with its own accounts, posts and requests.
export function answer(method, url, headers, state = {}, body = "") {
  const other = state.others?.[String(headers.authorization).slice("Bearer ".length)];
  if (other) return answer(method, url, { ...headers, authorization: `Bearer ${KEY}` }, other, body);
  state.requests?.push(`${method} ${url.pathname}`);
  if (url.hostname.endsWith(".r2.cloudflarestorage.com")) return store(url, headers, state, body);
  if (method !== "GET" && !/^\/v2\/(?:posts|media)/.test(url.pathname)) return reply(405, { error: { code: "method_not_allowed" } });
  if (state.status) return reply(state.status, { error: { code: "forced", message: "internal detail" } });
  if (headers.authorization !== `Bearer ${KEY}`) return reply(401, { error: { code: "unauthorized", message: "Invalid API key" } });
  const path = url.pathname.replace(/^\/v2/, "");
  const query = url.searchParams;
  const page = (rows) => {
    const start = Number(query.get("cursor") || 0);
    const limit = Number(query.get("limit") || 50);
    const hasMore = start + limit < rows.length;
    return reply(200, { data: rows.slice(start, start + limit), pagination: { hasMore, nextCursor: hasMore ? String(start + limit) : null } });
  };
  if (path.startsWith("/posts")) {
    const result = posts(method, path, query, headers, state, body ? JSON.parse(body) : null);
    return Array.isArray(result) ? page(result) : result;
  }
  if (path.startsWith("/media/uploads")) return uploads(method, path, headers, state, body);
  const now = state.now ?? Date.now();
  if (path === "/metrics/posts") return state.noAnalytics ? refuse(403, "analytics_required") : page(state.unmeasured ? [] : measuredPosts(query.get("accountId"), now));
  const [, listed, list, tag] = /^\/accounts\/([\w-]+)\/(sounds|hashtags)(?:\/([^/]+))?$/.exec(path) || [];
  if (listed) return listed !== "acc-instagram" || state.noTrends ? refuse(400, "platform_not_supported") : reply(200, list === "sounds" ? { data: SOUNDS } : { topMedia: taggedPosts(decodeURIComponent(tag), now), recentMedia: [] });
  const [, account, posted] = /^\/accounts\/([\w-]+)(\/posts)?$/.exec(path) || [];
  if (account) {
    const found = (state.accounts || ACCOUNTS).find(({ id }) => id === account);
    if (!found) return refuse(404, "account_not_found");
    if (posted && state.noPosts) return refuse(403, "insufficient_permissions");
    return posted ? page(state.feed?.[account] || []) : reply(200, found);
  }
  if (path === "/profiles") return page([{ id: "profile-1", name: "Atlas", isDefault: true }]);
  if (path === "/accounts") return page(state.accounts || ACCOUNTS);
  if (path === "/metrics/accounts") {
    if (query.get("attribution") === "received" && state.noAnalytics) return reply(403, { error: { code: "analytics_required" } });
    const [from, to] = [query.get("fromDate"), query.get("toDate")];
    if ((Date.parse(to) - Date.parse(from)) / DAY > 91) return reply(400, { error: { code: "invalid_range" } });
    const asked = query.get("metrics").split(",");
    const rows = query.get("accountId").split(",").flatMap((id) => rowsFor(id, state.now ?? Date.now(), state));
    return page(rows.filter(({ date }) => date >= from && date <= to).map((row) => ({ ...row, metrics: Object.fromEntries(Object.entries(row.metrics).filter(([name]) => asked.includes(name))) })));
  }
  return reply(404, { error: { code: "not_found" } });
}

export const fakeFetch = (state = {}) => async (url, init = {}) => {
  const { status, body } = answer(init.method || "GET", new URL(url), init.headers || {}, state, init.file ? { length: state.files.find(({ id }) => id === init.file).size } : init.body);
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
};
