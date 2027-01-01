// The read-only services and LinkedIn, as their documentation describes them, with made-up accounts. Used by the unit and browser tests.
export const KEYS = {
  instagram: "IGAAfaketoken0001", "instagram-unified": "EAAfakeunified001", "instagram-unified-eab": "EABfakeunified001", "facebook-person": "EAAfakeperson0001", "facebook-page": "EAAfakepage00001",
  youtube: "AIzaFakeKey000001", x: "AAAAfakeBearer001", twitterapis: "tw-fake-key-0001", linkedin: "AQFakeLinkedIn001", threads: "THAAfakethreads01",
};
// Meta starts these tokens with EAA or EAB.
const UNIFIED = [KEYS["instagram-unified"], KEYS["instagram-unified-eab"]];
export const HOSTS = { "graph.instagram.com": "instagram", "graph.facebook.com": "facebook", "rupload.facebook.com": "meta-upload", "www.googleapis.com": "youtube", "api.x.com": "x", "api.twitterapis.com": "twitterapis", "api.linkedin.com": "linkedin", "graph.threads.com": "threads" };
const SECRET = "private words of the service";
const DAY = 86_400_000;

const ok = (body) => ({ status: 200, body });
const meta = (code, status = 400, subcode = undefined) => ({ status, body: { error: { message: SECRET, type: "OAuthException", code, error_subcode: subcode } } });
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();

// What grows between two readings: `state.growth` adds to every running total.
const total = (state, value) => value + (state.growth || 0);

// Publishing on Instagram, for the accounts in `ids`. Without `state.publishes`, the key only reads. `state.instagramPosts` holds what was published.
// `state.containers`: what Meta prepares. `state.containerStates`: the state given at each reading, the last one for good. `state.publishAnswer`: what the request that publishes answers, `state.publishLost`: it publishes, then answers nothing useful.
const containerOf = (state, id) => (state.containers ||= []).find((item) => item.id === id);
function publishing(url, path, ids, state, { method = "GET", body } = {}) {
  const [, id, edge] = path.split("/");
  const container = containerOf(state, id);
  if (container && !edge) {
    const [code, status = code] = container.isPublished ? ["PUBLISHED"] : [(state.containerStates?.length > 1 ? state.containerStates.shift() : state.containerStates?.[0]) || (container.upload_type && !container.file ? "IN_PROGRESS" : "FINISHED")].flat();
    return ok({ id, status_code: code, status });
  }
  if (/^95\d+$/.test(id) && !edge) return ok({ id, permalink: `https://www.instagram.com/p/made-${id}/` });
  if (!ids.includes(id) || !["content_publishing_limit", "media", "media_publish"].includes(edge)) return null;
  if (state.limitDown && edge === "content_publishing_limit") return { status: 503, body: { error: SECRET } };
  if (state.publishes !== true) return meta(10, 403);
  if (edge === "content_publishing_limit") return ok({ data: [{ quota_usage: state.quotaUsed || 0, config: { quota_total: 25, quota_duration: 86_400 } }] });
  if (method !== "POST") return meta(100);
  const sent = Object.fromEntries(new URLSearchParams(String(body)));
  if (edge === "media") {
    if (state.mediaAnswer) return state.mediaAnswer;
    const made = { id: String(9000 + state.containers.length), account: id, ...sent };
    state.containers.push(made);
    return ok({ id: made.id, ...(sent.upload_type ? { uri: `https://rupload.facebook.com/ig-api-upload/v27.0/${made.id}` } : {}) });
  }
  const answer = state.publishAnswer;
  if (answer) return answer;
  const ready = containerOf(state, sent.creation_id);
  if (ready?.account !== id || ready.isPublished) return meta(24, 400, 2207008);
  ready.isPublished = true;
  (state.instagramPosts ||= []).push(ready);
  if (state.publishLost) return { status: 503, body: { error: SECRET } };
  return ok({ id: String(9500 + state.instagramPosts.length), ...(state.configIssue ? { config_issue: state.configIssue } : {}) });
}
export const metaError = meta;
// The host that receives the videos.
function uploads(url, token, state, { method, headers }) {
  const [, kind, , id] = url.pathname.split("/");
  const container = kind === "video-upload" ? state.reels?.find((item) => item.id === id) : containerOf(state, id);
  const owners = kind === "video-upload" ? [KEYS["facebook-page"]] : UNIFIED;
  if (method !== "POST" || !container || !owners.some((owner) => token === `OAuth ${owner}`) || !(headers.file_url || (headers.offset === "0" && Number(headers.file_size)))) return { status: 401, body: { debug_info: { retriable: false, type: "NotAuthorizedError", message: SECRET } } };
  if (state.uploadAnswer) return state.uploadAnswer;
  container.file = Number(headers.file_size) || headers.file_url;
  return ok({ success: true, message: "Upload successful." });
}

// What an Instagram account published: a reel and an album, and with `state.oldPost` a newer one without figures. `state.missingPostMetric`: a figure Meta refuses.
function instagramPosts(url, path, ids, state, { method = "GET" } = {}) {
  const [, id, edge] = path.split("/");
  if (method !== "GET") return null;
  if (ids.includes(id) && edge === "media") return ok({ data: [
    ...(state.oldPost ? [{ id: "9300", media_type: "IMAGE", permalink: "https://www.instagram.com/p/old/", timestamp: ago(4).replace(/\.\d+Z/, "+0000"), comments_count: 1 }] : []),
    { id: "9301", caption: "A calm week #planning", media_type: "VIDEO", media_url: "https://scontent.cdninstagram.com/v/reel.mp4", thumbnail_url: "https://scontent.cdninstagram.com/v/reel.jpg", permalink: "https://www.instagram.com/reel/one/", timestamp: ago(5).replace(/\.\d+Z/, "+0000"), like_count: 40, comments_count: 6 },
    { id: "9302", caption: "Three boards", media_type: "CAROUSEL_ALBUM", media_url: "https://scontent.cdninstagram.com/v/album.jpg", permalink: "https://www.instagram.com/p/two/", timestamp: ago(8).replace(/\.\d+Z/, "+0000"), like_count: 20, comments_count: 2 },
  ] });
  if (!["9300", "9301", "9302"].includes(id) || edge !== "insights") return null;
  const names = url.searchParams.get("metric").split(",");
  if (id === "9300" || names.includes(state.missingPostMetric)) return meta(100);
  const values = { views: 900, reach: 700, saved: 8, shares: 6 };
  return ok({ data: names.map((name) => ({ name, period: "lifetime", values: [{ value: values[name] }] })) });
}

function instagram(url, token, state, options) {
  if (token !== (state.instagramToken || KEYS.instagram)) return meta(190, 401);
  const path = url.pathname.replace(/^\/v[\d.]+/, "");
  if (path === "/refresh_access_token") { state.instagramToken = `${KEYS.instagram}-renewed`; return ok({ access_token: state.instagramToken, token_type: "bearer", expires_in: 5_184_000 }); }
  if (path === "/me") return ok({ user_id: "178400001", username: "atlas.app", name: "Atlas", followers_count: 5200, media_count: 41 });
  return path === "/me/insights" ? figures(url, state) : instagramPosts(url, path, ["178400001"], state, options) || publishing(url, path, ["178400001"], state, options) || meta(100);
}
function figures(url, state) {
  const names = url.searchParams.get("metric").split(",");
  if (names.includes(state.missingMetric)) return meta(100);
  const values = { views: 1000, reach: 800, likes: 60, comments: 10, shares: 5, saves: 5 };
  return ok({ data: names.map((name) => ({ name, period: "day", total_value: { value: values[name] } })) });
}

// Unified Login: a token of the business portfolio, for the accounts it shares. `state.unified` replaces what it gives.
function unified(url, state, options) {
  const { accounts = [{ id: "178400001", username: "atlas.app" }], lacks = null } = state.unified || {};
  const path = url.pathname.replace(/^\/v[\d.]+/, "");
  // Not an Instagram account: the system user of the portfolio.
  if (path === "/me") return ok({ id: "9000001" });
  if (path === "/me/assigned_instagram_accounts") return lacks === "instagram_basic" ? meta(10, 403) : ok({ data: accounts, paging: { cursors: { before: "a", after: "b" } } });
  const published = instagramPosts(url, path, accounts.map((item) => item.id), state, options) || publishing(url, path, accounts.map((item) => item.id), state, options);
  if (published) return published;
  const [, id, edge] = path.split("/");
  const account = accounts.find((item) => item.id === id);
  if (!account) return meta(100);
  if (!edge) return ok({ ...account, name: "Atlas", followers_count: 5200, media_count: 41 });
  if (edge !== "insights") return meta(100);
  return lacks === "instagram_manage_insights" || account.lacks ? meta(10, 403) : figures(url, state);
}

// Publishing on the Page. `state.pagePosts`: its posts, planned or out. `state.reels`: its videos. `state.photos`: the ones waiting for a post.
// `state.clock`: what time it is for Facebook. `state.feedAnswer`: the answer instead of a post. `state.feedLost`: the post is made, then the answer is lost.
// `state.reelWorking`: the videos are being processed. `state.finishMissed`: the last request of a reel never arrives. `state.finishRefused`: it is refused. `state.manyPlanned`: the list of planned posts has a next page.
const isOut = (state, item) => !item.scheduled_publish_time || Number(item.scheduled_publish_time) * 1000 <= (state.clock || Date.now());
function pagePublishing(path, state, { method = "GET", body, form, headers = {} }) {
  const [, id, edge] = path.split("/");
  const made = [...(state.pagePosts || []), ...(state.reels || [])].find((item) => item.id === id);
  if (made && method === "DELETE") {
    if (state.deleteAnswer) return state.deleteAnswer;
    for (const key of ["pagePosts", "reels"]) state[key] = (state[key] || []).filter((item) => item !== made);
    (state.deleted ||= []).push(id);
    return ok({ success: true });
  }
  if (made?.kind === "post") return ok({ id, is_published: isOut(state, made) });
  if (made) {
    if (state.reelWorking) return ok({ id, status: { video_status: "processing", processing_phase: { status: "in_progress" }, publishing_phase: { status: "not_started" } } });
    const publish = state.reelBroken ? "error" : !made.video_state ? "draft" : isOut(state, made) ? "published" : "scheduled";
    return ok({ id, status: { video_status: state.reelBroken ? "error" : "ready", processing_phase: { status: state.reelBroken ? "error" : "completed" }, publishing_phase: { status: "completed", publish_status: publish } } });
  }
  if (/^(1001_\d+|80\d+)$/.test(id) && !edge) return meta(100, 400, 33);
  if (id !== "1001") return null;
  const line = ({ id: post, message, scheduled_publish_time: at, made: time }) => ({ id: post, message, ...(at ? { scheduled_publish_time: Number(at) } : {}), created_time: new Date(time).toISOString() });
  if (edge === "scheduled_posts") return ok({ data: (state.pagePosts || []).filter((item) => !isOut(state, item)).map(line).filter(() => !state.manyPlanned), ...(state.manyPlanned ? { paging: { next: "https://graph.facebook.com/next" } } : {}) });
  if (edge === "published_posts" && state.pagePosts) return ok({ data: state.pagePosts.filter((item) => isOut(state, item)).map(line) });
  if (method !== "POST" || !["feed", "photos", "video_reels"].includes(edge)) return null;
  if (state.publishes !== true) return meta(200, 403);
  const multipart = String(headers["content-type"] || "").startsWith("multipart/form-data");
  const sent = form ? { ...form.fields, file: form.name } : multipart ? { published: /name="published"\r\n\r\nfalse/.test(String(body)) ? "false" : "true", file: /name="source"; filename=/.test(String(body)) ? "source" : null } : Object.fromEntries(new URLSearchParams(String(body)));
  if (edge === "photos") { (state.photos ||= []).push({ id: String(8500 + state.photos.length), ...sent }); return ok({ id: state.photos.at(-1).id }); }
  if (edge === "video_reels") {
    if (sent.upload_phase === "start") { (state.reels ||= []).push({ id: String(8000 + (state.reelCount = (state.reelCount || 0) + 1)), kind: "reel", made: Date.now() }); return ok({ video_id: state.reels.at(-1).id, upload_url: "https://rupload.facebook.com/video-upload/x" }); }
    const reel = state.reels.find((item) => item.id === sent.video_id);
    if (!reel?.file || state.finishRefused) return meta(100);
    if (state.finishMissed) return { status: 503, body: {} };
    Object.assign(reel, sent);
    return state.feedLost ? { status: 503, body: {} } : ok({ success: true });
  }
  if (state.feedAnswer) return state.feedAnswer;
  (state.pagePosts ||= []).push({ ...sent, id: `1001_${100 + (state.postCount = (state.postCount || 0) + 1)}`, kind: "post", made: Date.now() });
  return state.feedLost ? { status: 503, body: { error: SECRET } } : ok({ id: state.pagePosts.at(-1).id });
}

// The views and reach of the Page, with `state.pageViews`: none is given for a small Page. `state.refusedPageMetric`: a figure Meta ended. `state.noInsights`: the key lacks the right.
export const pageViews = (time) => 400 + (Math.floor(time / DAY) % 50);
function pageInsights(url, path, state) {
  const names = (url.searchParams.get("metric") || "").split(",");
  if (state.noInsights) return meta(200, 403);
  if (names.includes(state.refusedPageMetric)) return meta(100);
  if (path === "/1001_2/insights") return ok({ data: names.map((name) => ({ name, period: "lifetime", values: [{ value: { post_media_view: 300, post_total_media_view_unique: 210 }[name] }] })) });
  if (path !== "/1001/insights") return null;
  if (names.some((name) => !["page_media_view", "page_total_media_view_unique"].includes(name))) return meta(100);
  const [since, until] = ["since", "until"].map((name) => Number(url.searchParams.get(name)) * 1000);
  if (until - since > 90 * DAY) return meta(100);
  const values = [];
  // Days that end at 8:00, as Meta gives them, and only once they are over.
  for (let end = since + 8 * 3_600_000; end <= until; end += DAY) values.push(end);
  return ok({ data: state.pageViews ? names.map((name) => ({ name, period: "day", values: values.map((end) => ({ value: pageViews(end - DAY) - (name === "page_media_view" ? 0 : 100), end_time: new Date(end).toISOString().replace(".000Z", "+0000") })) })) : [] });
}

const summary = (count) => ({ data: [], summary: { total_count: count } });
function facebook(url, token, state, options) {
  const path = url.pathname.replace(/^\/v[\d.]+/, "");
  if (UNIFIED.includes(token) && !state.unifiedEnded) return unified(url, state, options);
  // A token of Facebook itself has no list of Instagram accounts.
  if (path === "/me/assigned_instagram_accounts" && [KEYS["facebook-person"], KEYS["facebook-page"]].includes(token)) return meta(100);
  const page = { id: "1001", name: "Atlas", username: "atlas.page", followers_count: 900, fan_count: 880 };
  if (path === "/me/accounts") return token === (state.facebookToken || KEYS["facebook-person"]) ? ok({ data: state.noPages ? [] : [{ ...page, access_token: KEYS["facebook-page"], tasks: state.pageTasks || ["ANALYZE", "CREATE_CONTENT"] }] }) : token === KEYS["facebook-page"] ? meta(100) : meta(190, 401);
  if (path === "/me/permissions" && token === (state.facebookToken || KEYS["facebook-person"])) return state.permissionsDown ? { status: 503, body: {} } : ok({ data: [{ permission: "pages_show_list", status: "granted" }, { permission: "pages_manage_posts", status: state.publishes === true ? "granted" : "declined" }] });
  // A Page of a business portfolio is not in /me/accounts. `state.scopes`: what the token says of itself. `state.portfolio`: what each Page answers to it, by id.
  if (token === (state.facebookToken || KEYS["facebook-person"])) {
    if (path === "/debug_token") return url.searchParams.get("input_token") !== token ? meta(100) : state.debugAnswer || ok({ data: { is_valid: true, scopes: ["read_insights", ...(state.scopes || []).map((item) => item?.scope), ...(state.plainScopes || [])], granular_scopes: state.scopes || [] } });
    const answer = state.portfolio?.[path.slice(1)];
    // Read by its id, a Page has no `tasks`.
    if (answer && url.searchParams.get("fields")?.split(",").includes("tasks")) return meta(100);
    if (answer) return answer.status ? answer : ok({ ...(path === "/1001" ? page : {}), id: path.slice(1), ...answer });
    if (/^\/\d+$/.test(path)) return meta(100, 400, 33);
  }
  if (token !== KEYS["facebook-page"]) return meta(190, 401);
  if (path === "/me") return ok(page);
  const seen = path.endsWith("/insights") && pageInsights(url, path, state);
  if (seen) return seen;
  if (path === "/1001" && url.searchParams.get("fields")?.startsWith("picture")) return ok({ id: "1001", picture: { data: { url: "https://scontent.xx.fbcdn.net/v/page.jpg" } } });
  const published = pagePublishing(path, state, options);
  if (published) return published;
  if (path === "/1001/video_reels") return ok({ data: [{ id: "7001", created_time: ago(5), description: "A week in one minute", permalink_url: "/reel/7001/", picture: "https://scontent.xx.fbcdn.net/v/reel.jpg", likes: summary(total(state, 20)), comments: summary(3) }] });
  if (path === "/7001/video_insights") return state.noPlays ? meta(10, 403) : ok({ data: [{ name: "blue_reels_play_count", values: [{ value: total(state, 600) }] }, { name: "post_video_social_actions", values: [{ value: { SHARE: 4 } }] }] });
  if (path === "/1001/published_posts") return ok({ data: [
    { id: "1001_1", created_time: ago(5), permalink_url: "https://www.facebook.com/reel/7001/", likes: summary(total(state, 20)), comments: summary(3) },
    ...(state.writtenPost ? [{ id: "1001_2", created_time: ago(6), message: "Three boards #planning", full_picture: "https://scontent.xx.fbcdn.net/v/post.jpg", attachments: { data: [{ media_type: "photo" }] }, permalink_url: "https://www.facebook.com/1001/posts/2", likes: summary(total(state, 9)), comments: summary(1), shares: { count: 2 } }] : []),
  ] });
  return meta(100);
}

const google = (status, reason) => ({ status, body: { error: { code: status, message: SECRET, errors: [{ reason }], details: [{ reason }] } } });
function youtube(url, key, state) {
  if (key !== (state.youtubeKey || KEYS.youtube)) return google(400, "API_KEY_INVALID");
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
  if (token !== (state.xToken || KEYS.x)) return { status: 401, body: { title: "Unauthorized", detail: SECRET } };
  if (state.xCredits === 0) return { status: 402, body: { title: "CreditsDepleted", detail: SECRET } };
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

// LinkedIn: a profile, and a Page when `state.linkedinPages`. `state.linkedinPosts` holds what was published, `state.linkedinFiles` the files received.
export const PERSON = "urn:li:person:p-Atlas_1";
export const PAGE = "urn:li:organization:9001";
function linkedin(url, token, state, { method = "GET", body, headers = {} } = {}) {
  const no = (status, message = SECRET) => ({ status, body: { status, message } });
  if (token !== (state.linkedinToken || KEYS.linkedin)) return no(401);
  const { pathname: path } = url;
  if (path === "/v2/userinfo") return ok({ sub: "p-Atlas_1", name: "Zoé Atlas", picture: "https://media.licdn.com/me.jpg" });
  if (path.startsWith("/rest/") && !/^\d{6}$/.test(headers["linkedin-version"] || "")) return no(400);
  if (headers["x-restli-protocol-version"] !== "2.0.0" && !path.startsWith("/mediaUpload/")) return no(400);
  const isPage = path.startsWith("/rest/");
  if (isPage && !state.linkedinPages) return no(403);
  if (path === "/rest/organizationAcls") return ok({ elements: [{ role: "ADMINISTRATOR", organization: PAGE, state: "APPROVED" }, { role: "ANALYST", organization: "urn:li:organization:9002", state: "APPROVED" }] });
  if (path === "/rest/organizations/9001") return ok({ id: 9001, localizedName: "Atlas", vanityName: "atlas" });
  const upload = (place) => `${state.linkedinHost || "https://api.linkedin.com"}/mediaUpload/${place}`;
  if (path === "/v2/assets" && method === "POST") return ok({ value: { uploadMechanism: { "com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest": { headers: {}, uploadUrl: upload("A1") } }, asset: "urn:li:digitalmediaAsset:A1" } });
  if (path === "/rest/images" && method === "POST") return ok({ value: { uploadUrl: upload("I1"), image: "urn:li:image:I1" } });
  if (path.startsWith("/mediaUpload/") && method === "PUT") { (state.linkedinFiles ||= []).push(path.split("/").at(-1)); return { status: 201, body: {} }; }
  if (!["/v2/ugcPosts", "/rest/posts"].includes(path) || method !== "POST") return no(404);
  const sent = JSON.parse(body);
  (state.linkedinPosts ||= []).push(sent);
  if (state.linkedinAnswer) return no(...state.linkedinAnswer);
  const id = `urn:li:share:${700 + state.linkedinPosts.length}`;
  return { status: 201, body: isPage ? {} : { id }, headers: { "x-restli-id": id } };
}

// Threads: one account. `state.threadsScopes`: the permissions of the key. `state.threadsPosts` holds what was published, `state.threadsContainers` what Meta prepares.
// `state.threadsStates`: the state given at each reading, the last one for good. `state.threadsAnswer`: what the request that publishes answers. `state.threadsLost`: it publishes, then the answer is lost.
// Another number each day, so that a figure on the wrong day shows.
export const threadsViews = (time) => 300 + (Math.floor(time / DAY) % 50);
export const THREADS_ID = "17841400000000000001";
function threads(url, token, state, { method = "GET", body } = {}) {
  if (token !== (state.threadsToken || KEYS.threads)) return meta(190, 401);
  if (url.pathname === "/refresh_access_token") {
    if (url.searchParams.get("grant_type") !== "th_refresh_token") return meta(100);
    state.threadsToken = `${KEYS.threads}-renewed`;
    return ok({ access_token: state.threadsToken, token_type: "bearer", expires_in: 5_184_000 });
  }
  if (!url.pathname.startsWith("/v1.0/")) return meta(100);
  const scopes = state.threadsScopes || ["threads_basic", "threads_manage_insights", "threads_content_publish"];
  const [, id, edge] = url.pathname.replace("/v1.0", "").split("/");
  if (id === "me" && !edge) return ok({ id: state.threadsId ?? THREADS_ID, username: "atlas.app", name: "Atlas" });
  if (id === "debug_token") return state.scopesDown ? { status: 503, body: {} } : ok({ data: { is_valid: true, scopes, user_id: THREADS_ID } });
  const container = (state.threadsContainers ||= []).find((item) => item.id === id);
  if (container && !edge) {
    const [status, reason] = container.isPublished ? ["PUBLISHED"] : [(state.threadsStates?.length > 1 ? state.threadsStates.shift() : state.threadsStates?.[0]) || "FINISHED"].flat();
    return ok({ id, status, ...(reason ? { error_message: reason } : {}) });
  }
  if (/^97\d+$/.test(id) && !edge) return ok({ id, permalink: `https://www.threads.com/@atlas.app/post/made-${id}` });
  if (id !== THREADS_ID) return meta(100);
  if (edge === "threads_insights") {
    if (!scopes.includes("threads_manage_insights")) return meta(10, 403);
    const names = url.searchParams.get("metric").split(",");
    if (names.includes("followers_count")) return state.followersDown ? { status: 503, body: {} } : ok({ data: [{ name: "followers_count", period: "day", total_value: { value: 640 } }] });
    const [since, until] = ["since", "until"].map((name) => Number(url.searchParams.get(name)) * 1000);
    if (names.includes("views")) {
      if (state.noThreadsViews) return meta(100);
      // Days that end at 8:00, as Meta gives them.
      const values = [];
      for (let end = since + DAY + 8 * 3_600_000; end - DAY < until; end += DAY) values.push({ value: threadsViews(end - DAY), end_time: new Date(end).toISOString().replace(".000Z", "+0000") });
      return ok({ data: [{ name: "views", period: "day", values }] });
    }
    const values = { likes: 12, replies: 3, reposts: 2, quotes: 1 };
    return ok({ data: names.map((name) => ({ name, period: "day", total_value: { value: values[name] } })) });
  }
  if (!["threads_publishing_limit", "threads", "threads_publish"].includes(edge)) return meta(100);
  if (!scopes.includes("threads_content_publish")) return meta(10, 403);
  if (edge === "threads_publishing_limit") return ok({ data: [{ quota_usage: state.quotaUsed || 0, config: { quota_total: 250, quota_duration: 86_400 } }] });
  if (method !== "POST") return meta(100);
  const sent = Object.fromEntries(new URLSearchParams(String(body)));
  if (edge === "threads") {
    if (state.threadsRefused) return state.threadsRefused;
    state.threadsContainers.push({ id: String(9600 + state.threadsContainers.length), ...sent });
    return ok({ id: state.threadsContainers.at(-1).id });
  }
  (state.threadsTries ||= []).push(sent.creation_id);
  if (state.threadsAnswer) return state.threadsAnswer;
  const ready = state.threadsContainers.find((item) => item.id === sent.creation_id);
  if (!ready) return meta(24, 400);
  if (!ready.isPublished) { ready.isPublished = true; (state.threadsPosts ||= []).push(ready); }
  return state.threadsLost ? { status: 503, body: { error: SECRET } } : ok({ id: String(9700 + state.threadsPosts.indexOf(ready)) });
}

const SERVICES = { threads, instagram, facebook, "meta-upload": uploads, youtube, x, twitterapis, linkedin };
// { status, body } of one request, or null when the address belongs to none of them. `state.asked` lists them.
export function answerService(url, headers, state, { method, body, form } = {}) {
  const id = HOSTS[url.hostname];
  if (!id) return null;
  (state.asked ||= []).push(`${id} ${url.pathname}${url.search}`);
  if (state.down === id) return { status: 500, body: { error: SECRET } };
  return SERVICES[id](url, headers["x-goog-api-key"] || String(headers.authorization || "").replace(/^Bearer /, ""), state, { method, body, form, headers });
}
