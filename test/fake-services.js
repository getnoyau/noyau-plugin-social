// The five read-only services, as their documentation describes them, with made-up accounts. Used by the unit and browser tests.
export const KEYS = {
  instagram: "IGAAfaketoken0001", "facebook-person": "EAAfakeperson0001", "facebook-page": "EAAfakepage00001",
  youtube: "AIzaFakeKey000001", x: "AAAAfakeBearer001", twitterapis: "tw-fake-key-0001",
};
export const HOSTS = { "graph.instagram.com": "instagram", "graph.facebook.com": "facebook", "www.googleapis.com": "youtube", "api.x.com": "x", "api.twitterapis.com": "twitterapis" };
const SECRET = "private words of the service";
const DAY = 86_400_000;

const ok = (body) => ({ status: 200, body });
const meta = (code, status = 400) => ({ status, body: { error: { message: SECRET, type: "OAuthException", code } } });
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();

// What grows between two readings: `state.growth` adds to every running total.
const total = (state, value) => value + (state.growth || 0);

function instagram(url, token, state) {
  if (token !== (state.instagramToken || KEYS.instagram)) return meta(190, 401);
  const path = url.pathname.replace(/^\/v[\d.]+/, "");
  if (path === "/refresh_access_token") { state.instagramToken = `${KEYS.instagram}-renewed`; return ok({ access_token: state.instagramToken, token_type: "bearer", expires_in: 5_184_000 }); }
  if (path === "/me") return ok({ user_id: "178400001", username: "atlas.app", name: "Atlas", followers_count: 5200, media_count: 41 });
  if (path !== "/me/insights") return meta(100);
  const names = url.searchParams.get("metric").split(",");
  if (names.includes(state.missingMetric)) return meta(100);
  const values = { views: 1000, reach: 800, likes: 60, comments: 10, shares: 5, saves: 5 };
  return ok({ data: names.map((name) => ({ name, period: "day", total_value: { value: values[name] } })) });
}

const summary = (count) => ({ data: [], summary: { total_count: count } });
function facebook(url, token, state) {
  const path = url.pathname.replace(/^\/v[\d.]+/, "");
  const page = { id: "1001", name: "Atlas", username: "atlas.page", followers_count: 900, fan_count: 880 };
  if (path === "/me/accounts") return token === KEYS["facebook-person"] ? ok({ data: state.noPages ? [] : [{ ...page, access_token: KEYS["facebook-page"] }] }) : token === KEYS["facebook-page"] ? meta(100) : meta(190, 401);
  if (token !== KEYS["facebook-page"]) return meta(190, 401);
  if (path === "/me") return ok(page);
  if (path === "/1001/video_reels") return ok({ data: [{ id: "7001", created_time: ago(5), likes: summary(total(state, 20)), comments: summary(3) }] });
  if (path === "/7001/video_insights") return state.noPlays ? meta(10, 403) : ok({ data: [{ name: "blue_reels_play_count", values: [{ value: total(state, 600) }] }, { name: "post_video_social_actions", values: [{ value: { SHARE: 4 } }] }] });
  if (path === "/1001/published_posts") return ok({ data: [
    { id: "1001_1", created_time: ago(5), permalink_url: "https://www.facebook.com/reel/7001/", likes: summary(total(state, 20)), comments: summary(3) },
    ...(state.writtenPost ? [{ id: "1001_2", created_time: ago(6), permalink_url: "https://www.facebook.com/1001/posts/2", likes: summary(total(state, 9)), comments: summary(1), shares: { count: 2 } }] : []),
  ] });
  return meta(100);
}

const google = (status, reason) => ({ status, body: { error: { code: status, message: SECRET, errors: [{ reason }], details: [{ reason }] } } });
function youtube(url, key, state) {
  if (key !== KEYS.youtube) return google(400, "API_KEY_INVALID");
  const path = url.pathname.replace("/youtube/v3", "");
  if (state.quota) return google(403, "quotaExceeded");
  if (path === "/i18nLanguages") return ok({ items: [] });
  if (path === "/channels") return ok({ items: url.searchParams.get("forHandle") === "atlas.tv" ? [{ statistics: { subscriberCount: "3100", hiddenSubscriberCount: Boolean(state.hidden), videoCount: "2", viewCount: "90000" }, contentDetails: { relatedPlaylists: { uploads: "UUatlas" } } }] : [] });
  if (path === "/playlistItems") return state.noVideos ? google(500, "backendError") : ok({ items: [{ contentDetails: { videoId: "v1" } }, { contentDetails: { videoId: "v2" } }] });
  if (path === "/videos") return ok({ items: [
    { id: "v1", snippet: { publishedAt: ago(20) }, statistics: { viewCount: String(total(state, 4000)), likeCount: String(total(state, 200)), commentCount: "12" } },
    { id: "v2", snippet: { publishedAt: ago(9) }, statistics: { viewCount: String(total(state, 900)), commentCount: "4" } },
  ] });
  return google(404, "notFound");
}

function x(url, token, state) {
  if (token !== KEYS.x) return { status: 401, body: { title: "Unauthorized", detail: SECRET } };
  if (url.pathname === "/2/usage/tweets") return ok({ data: { project_usage: "1" } });
  if (url.pathname.toLowerCase() === "/2/users/by/username/atlas_hq") return ok({ data: { id: "77", username: "atlas_hq", public_metrics: { followers_count: 2400, tweet_count: 310 } } });
  if (url.pathname === "/2/users/77/tweets") return state.noPosts ? { status: 503, body: { detail: SECRET } } : ok({ data: [{ id: "t1", created_at: ago(3), public_metrics: { impression_count: total(state, 1500), like_count: total(state, 30), reply_count: 4, retweet_count: 5, quote_count: 1, bookmark_count: 2 } }] });
  return ok({ errors: [{ title: "Not Found Error", detail: SECRET }] });
}

function twitterapis(url, key, state) {
  if (key !== KEYS.twitterapis) return { status: 401, body: { error: SECRET } };
  if (url.pathname === "/account/me") return ok({ balance: 5 });
  if (state.noCapacity) return { status: 503, body: { error: "no_capacity", message: SECRET } };
  if (url.pathname === "/twitter/user/info") return url.searchParams.get("username").toLowerCase() === "atlas_hq" ? ok({ user: { id: "77", username: "atlas_hq", followers_count: 2400 } }) : { status: 404, body: { error: SECRET } };
  if (url.pathname === "/twitter/user/tweets") return state.noPosts ? { status: 500, body: { error: SECRET } } : ok({ has_more: false, tweets: [
    { id: "t1", created_at: ago(3), is_reply: false, is_retweet: false, view_count: total(state, 1500), favorite_count: total(state, 30), reply_count: 4, retweet_count: 5, quote_count: 1, bookmark_count: 2 },
    { id: "t2", created_at: ago(2), is_reply: false, is_retweet: true, view_count: 999999, favorite_count: 999 },
  ] });
  return { status: 404, body: {} };
}

const SERVICES = { instagram, facebook, youtube, x, twitterapis };
// { status, body } of one request, or null when the address belongs to none of them. `state.asked` lists them.
export function answerService(url, headers, state) {
  const id = HOSTS[url.hostname];
  if (!id) return null;
  (state.asked ||= []).push(`${id} ${url.pathname}${url.search}`);
  if (state.down === id) return { status: 500, body: { error: SECRET } };
  return SERVICES[id](url, headers["x-goog-api-key"] || String(headers.authorization || "").replace(/^Bearer /, ""), state);
}
