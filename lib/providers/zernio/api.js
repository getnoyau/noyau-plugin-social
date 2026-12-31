import { READ_NETWORK_IDS } from "../../networks.js";

// Client of the Zernio API v2 (docs.zernio.com). It reads figures, and writes nothing but the posts the user schedules (see publish.js).
export const ZERNIO_URL = "https://api.zernio.com/v2";
// Zernio's name of each network, when it differs from this plugin's.
const PLATFORMS = { x: "twitter" };
export const platformOf = (network) => PLATFORMS[network] || network;
const BY_PLATFORM = new Map(READ_NETWORK_IDS.map((id) => [platformOf(id), id]));
export const networkOf = (platform) => BY_PLATFORM.get(platform) || null;
const PAGES_MAX = 60;
export const METRICS = ["followers", "mediaCount", "videoCount", "postsCount", "tweetCount", "views", "impressions", "reach", "likes", "comments", "shares", "saves"];
const POST_METRICS = METRICS.slice(METRICS.indexOf("views"));

const fail = (message, code, statusCode = 502) => Object.assign(new Error(message), { code, statusCode });

function failure(status) {
  if (status === 401) return fail("Zernio refused the API key. Create a new one in Zernio and enter it again.", "key", 422);
  if (status === 402 || status === 403) return fail("Your Zernio plan or key does not give access to analytics.", "access", 422);
  if (status === 429) return fail("Zernio is limiting requests. The next update will try again.", "busy", 429);
  return fail(`Zernio did not answer correctly (${status}). The next update will try again.`, "down");
}

export function zernio(ctx, key, { wait = null } = {}) {
  async function get(path, params) {
    const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value != null));
    for (let attempt = 0; ; attempt += 1) {
      let response;
      try { response = await ctx.fetch(`${ZERNIO_URL}${path}?${query}`, { headers: { authorization: `Bearer ${key}`, accept: "application/json" } }); }
      catch { throw fail("Zernio cannot be reached. The next update will try again.", "down"); }
      if (response.ok) return response.json();
      // The per-minute budget slides, so a background run waits; a page request answers at once.
      if (response.status === 429 && wait && attempt < 3) { await wait(20_000); continue; }
      throw failure(response.status);
    }
  }

  // One write, never repeated here: the caller decides after an unclear answer. Returns { status, body }.
  async function send(method, path, body, headers = {}) {
    let response;
    try {
      response = await ctx.fetch(`${ZERNIO_URL}${path}`, {
        method, headers: { authorization: `Bearer ${key}`, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}), ...headers },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch { return { status: 0, body: {} }; }
    return { status: response.status, body: await response.json().catch(() => ({})) };
  }

  // A device file as the whole body: Noyau streams it, the plugin never holds it.
  async function upload(path, file, headers) {
    let response;
    try { response = await ctx.fetch(`${ZERNIO_URL}${path}`, { method: "POST", headers: { authorization: `Bearer ${key}`, accept: "application/json", ...headers }, file }); }
    catch { return { status: 0, body: {} }; }
    return { status: response.status, body: await response.json().catch(() => ({})) };
  }

  async function all(path, params) {
    const rows = [];
    let cursor = null;
    for (let page = 0; page < PAGES_MAX; page += 1) {
      const reply = await get(path, { ...params, limit: 100, cursor });
      rows.push(...(reply.data || []));
      cursor = reply.pagination?.hasMore ? reply.pagination.nextCursor : null;
      if (!cursor) return rows;
    }
    throw fail("Zernio returned more data than expected.", "down");
  }

  return {
    get, all, send, upload,
    profiles: () => all("/profiles", {}),
    accounts: () => all("/accounts", { category: "social" }),
    // One row per account and day. "received" counts each interaction on the day it arrived.
    async daily(accountIds, fromDate, toDate) {
      const query = { accountId: accountIds.join(","), fromDate, toDate, granularity: "day", groupBy: "account" };
      try {
        return { rows: await all("/metrics/accounts", { ...query, metrics: METRICS.join(","), attribution: "received" }), limited: false };
      } catch (error) {
        if (error.code !== "access") throw error;
        // Without analytics access Zernio still gives post totals, counted on the day each post was published.
        return { rows: await all("/metrics/accounts", { ...query, metrics: POST_METRICS.join(","), attribution: "publish" }), limited: true };
      }
    },
  };
}

const number = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);

// Zernio's metric names to the ones this plugin stores. Unknown values are left out, never stored as 0.
export function metricValues(metrics = {}) {
  const values = {
    followers: number(metrics.followers),
    posts: number(metrics.mediaCount) ?? number(metrics.videoCount) ?? number(metrics.postsCount) ?? number(metrics.tweetCount),
    // Some networks report impressions instead of views.
    views: number(metrics.views) || (number(metrics.impressions) ?? number(metrics.views)),
    reach: number(metrics.reach),
    likes: number(metrics.likes), comments: number(metrics.comments), shares: number(metrics.shares), saves: number(metrics.saves),
  };
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null));
}
