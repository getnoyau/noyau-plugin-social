// A small Zernio API v2: two connected accounts and 31 days of figures. Used by the unit and browser tests.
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

// Answers { status, body } for a request. `state` lets a test change the key, the accounts or force an error.
export function answer(method, url, headers, state = {}) {
  state.requests?.push(`${method} ${url.pathname}`);
  if (method !== "GET") return reply(405, { error: { code: "method_not_allowed" } });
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
  const { status, body } = answer(init.method || "GET", new URL(url), init.headers || {}, state);
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
};
