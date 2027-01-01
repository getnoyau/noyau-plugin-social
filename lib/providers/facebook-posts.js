// What a Page published, and the views and reach of the whole Page. Reads only.
// Meta ended page_impressions_unique and post_impressions_unique on 15 June 2026. Their place is taken by the "media view" figures: developers.facebook.com/docs/graph-api/reference/insights
// A reel is not read as a post: it has its own list and its own figures. developers.facebook.com/docs/graph-api/reference/page-post
import { addDays } from "../stats.js";
import { dayEnding, isoOf, measure } from "./meta.js";
import { number, some } from "./read.js";

const COUNTS = "likes.summary(true).limit(0),comments.summary(true).limit(0)";
const LISTED = 50;
const REELS_WITH_PLAYS = 25;
const AT_ONCE = 5;
const DAY_NAMES = { page_media_view: "views", page_total_media_view_unique: "reach" };
const POST_NAMES = { post_media_view: "views", post_total_media_view_unique: "reach" };
// Meta gives 90 days at most in one request.
const DAYS = 89;
const LIKES_NEEDED = 100;

const counts = (item) => ({ at: item.created_time || null, likes: number(item.likes?.summary?.total_count), comments: number(item.comments?.summary?.total_count) });
const address = (url) => (url?.startsWith("/") ? `https://www.facebook.com${url}` : url || null);
const reelIn = (url) => /\/(?:reel|videos)\/(?:[^/]+\/)*(\d+)/.exec(url || "")?.[1];
const quietly = async (read) => { try { return await read(); } catch (failure) { if (!failure.statusCode) throw failure; return null; } };

export async function reels(client, id) {
  return (await client(`/${id}/video_reels`, { fields: `id,created_time,description,permalink_url,picture,${COUNTS}`, limit: LISTED })).data || [];
}
export async function reelFigures(client, videos, optional = quietly) {
  const plays = await some(videos.slice(0, REELS_WITH_PLAYS), AT_ONCE, (reel) => optional(() => client(`/${encodeURIComponent(reel.id)}/video_insights`, { metric: "blue_reels_play_count,post_video_social_actions" })));
  return videos.map((reel, index) => {
    const value = (name) => plays[index]?.data?.find((item) => item.name === name)?.values?.[0]?.value;
    return { id: reel.id, ...counts(reel), views: number(value("blue_reels_play_count")), shares: number(value("post_video_social_actions")?.SHARE) };
  });
}

export async function written(client, id) {
  return (await client(`/${id}/published_posts`, { fields: `id,created_time,message,permalink_url,full_picture,attachments{media_type},shares,${COUNTS}`, limit: LISTED })).data || [];
}
export const writtenFigures = (item) => ({ id: item.id, ...counts(item), shares: number(item.shares?.count) ?? 0 });
// A reel can also be in the list of posts, under another id: count it once.
export const withoutReels = (posts, videos) => { const ids = new Set(videos.map((reel) => String(reel.id))); return posts.filter((item) => !ids.has(reelIn(item.permalink_url))); };

// One of the two lists is enough to show something.
async function lists(client, id) {
  const [videos, posts] = await Promise.allSettled([reels(client, id), written(client, id)]);
  const found = { videos: videos.value || [], posts: withoutReels(posts.value || [], videos.value || []) };
  const failure = videos.reason || posts.reason;
  if (failure && (!failure.statusCode || !(found.videos.length + found.posts.length))) throw failure;
  return found;
}
function formatOf({ attachments }) {
  const type = attachments?.data?.[0]?.media_type || "";
  return /video/.test(type) ? "video" : type === "album" ? "carousel" : type === "photo" ? "image" : "text";
}
const KINDS = { video: "video", carousel: "album" };

// The last posts, for the grid of the profile.
export async function recent(client, id, limit) {
  const { videos, posts } = await lists(client, id);
  return [
    ...videos.map((reel) => ({ id: reel.id, text: reel.description, at: isoOf(reel.created_time), url: address(reel.permalink_url), picture: reel.picture, kind: "video" })),
    ...posts.map((item) => ({ id: item.id, text: item.message, at: isoOf(item.created_time), url: address(item.permalink_url), picture: item.full_picture, kind: KINDS[formatOf(item)] || "image" })),
  ].filter(({ at }) => at).sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

// The posts of these days with their figures, for the audit.
export async function measured(client, id, from, to) {
  const all = await lists(client, id);
  const within = (item) => { const date = isoOf(item.created_time)?.slice(0, 10); return date >= from && date <= to; };
  const videos = all.videos.filter(within);
  const posts = all.posts.filter(within);
  const [plays, seen] = await Promise.all([
    reelFigures(client, videos),
    measure(posts, POST_NAMES, (item, names) => client(`/${encodeURIComponent(item.id)}/insights`, { metric: names.join(",") })),
  ]);
  return [
    ...videos.map((reel, index) => ({ ...plays[index], at: isoOf(reel.created_time), url: address(reel.permalink_url), text: reel.description || "", format: "video" })),
    ...posts.map((item, index) => ({ ...writtenFigures(item), ...seen[index], at: isoOf(item.created_time), url: address(item.permalink_url), text: item.message || "", format: formatOf(item) })),
  ];
}

// The views and reach of each day, always for the whole period: it is one request all the same, and it completes the days read before these figures existed.
export async function pageDays(client, page, to) {
  const names = Object.keys(DAY_NAMES);
  const failures = [];
  const read = async (asked) => {
    try { return (await client(`/${page.id}/insights`, { metric: asked.join(","), period: "day", since: Date.parse(addDays(to, 1 - DAYS)) / 1000, until: Math.min(Date.parse(addDays(to, 1)), Date.now()) / 1000 | 0 })).data || []; }
    catch (failure) { if (!failure.statusCode) throw failure; failures.push(failure.code); return []; }
  };
  let found = await read(names);
  // One figure Meta does not know refuses them both.
  if (failures[0] === "refused") { failures.length = 0; found = (await Promise.all(names.map((name) => read([name])))).flat(); }
  const days = new Map();
  for (const { name, values = [] } of found) for (const { value, end_time: end } of DAY_NAMES[name] ? values : []) {
    const date = dayEnding(end);
    if (date && number(value) !== null) days.set(date, { ...days.get(date), [DAY_NAMES[name]]: number(value) });
  }
  const lacking = Object.values(DAY_NAMES).filter((name) => ![...days.values()].some((values) => name in values));
  return { days, failed: failures.length > 0, lacking: lacking.length ? reasonOf(lacking.join(" and "), failures[0], page) : null };
}
function reasonOf(names, code, { fan_count: likes }) {
  if (code === "access") return `The ${names} of this Page cannot be read: this key lacks the permission read_insights.`;
  if (code === "refused") return `Facebook does not give the ${names} of this Page.`;
  if (code) return `Facebook did not give the ${names} of this Page this time. The next update will try again.`;
  return number(likes) !== null && likes < LIKES_NEEDED ? `Facebook gives the ${names} of a Page from ${LIKES_NEEDED} likes on.` : `Facebook gave no ${names.replace(" and ", " or ")} for this Page.`;
}
