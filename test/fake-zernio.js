// A small Zernio API v2: two connected accounts, 31 days of figures, and posts that stay in memory. Nothing is published. Used by the unit and browser tests.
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

// Answers { status, body } for a request. `state` lets a test change the key, the accounts or force an error.
export function answer(method, url, headers, state = {}, body = "") {
  state.requests?.push(`${method} ${url.pathname}`);
  if (method !== "GET" && !url.pathname.startsWith("/v2/posts")) return reply(405, { error: { code: "method_not_allowed" } });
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
  const { status, body } = answer(init.method || "GET", new URL(url), init.headers || {}, state, init.body);
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
};
