// The results of the posts sent with Buffer. Buffer reads the networks once a day, so one reading a day is enough for every page.
import { exclusive } from "../../queue.js";
import { number, sum } from "../read.js";
import { https } from "./api.js";
import { refreshedAt } from "./channels.js";
import { groupsOf } from "./publish.js";
import { statusOf } from "./posts.js";

const KEY = "buffer.figures";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const KEPT_MS = 20 * HOUR;
const ASKED_MS = HOUR;
// A free plan gives 31 days.
const DAYS = { free: 31, paid: 90 };
const FREE_QUEUE = 10;
const TEXT_MAX = 1000;
const FIELDS = "id status text dueAt sentAt externalLink channelId schedulingType notificationStatus assets { type } metrics { type value } metricsUpdatedAt";

// A figure the network left out comes back as 0. So an audience of 0 is unknown, and so are the reactions to a post nobody is known to have seen.
export function valuesOf({ metrics, metricsUpdatedAt }) {
  if (!metricsUpdatedAt || !Array.isArray(metrics)) return {};
  const given = new Map(metrics.map(({ type, value }) => [type, number(Math.round(value))]));
  const audience = (name) => given.get(name) || null;
  const values = {
    views: audience("views") || audience("impressions"), reach: audience("reach"),
    likes: given.get("reactions") ?? null, comments: given.get("comments") ?? null, shares: sum(given.get("shares"), given.get("reposts"), given.get("quotes")), saves: given.get("saves") ?? null,
  };
  const read = Object.values(values).some(Boolean);
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null && read));
}

const formatOf = ({ assets = [] }) => (assets.length > 1 ? "carousel" : { video: "video", image: "image" }[assets[0]?.type] || "text");
const rowOf = (node) => ({ id: node.id, channel: node.channelId, at: node.sentAt || node.dueAt, url: https(node.externalLink), text: String(node.text || "").slice(0, TEXT_MAX), format: formatOf(node), ...valuesOf(node) });

export function figuresOf(ctx, channels, posts) {
  // { at, channels, posts }, for these channels and those already asked: one request for all of them.
  const read = (links) => exclusive(KEY, async () => {
    const saved = await ctx.storage.get(KEY);
    const { all, organizations } = await channels.read();
    const byId = new Map(all.map((item) => [item.id, item]));
    const now = Date.now();
    const wanted = links.filter((link) => byId.has(link));
    const covers = saved && wanted.every((link) => saved.channels.includes(link));
    const asked = saved && await refreshedAt(ctx) > saved.at && now - saved.at > ASKED_MS;
    if (covers && !asked && now - saved.at < KEPT_MS) return saved;
    const list = [...new Set([...(saved?.channels || []).filter((link) => byId.has(link)), ...wanted])];
    if (!list.length) return { at: now, channels: [], posts: [] };
    const days = organizations.some(({ queue }) => queue > FREE_QUEUE) ? DAYS.paid : DAYS.free;
    let nodes;
    try { nodes = await posts.pages(groupsOf(list, byId), { fields: FIELDS, needs: "insightsRead", where: { status: ["sent"], startDate: new Date(now - days * DAY).toISOString() } }); }
    catch (failure) { if (covers && ["busy", "down"].includes(failure.code)) return saved; throw failure; }
    const next = { at: now, channels: list, posts: nodes.filter((node) => statusOf(node) === "published").map(rowOf) };
    await ctx.storage.set(KEY, next);
    return next;
  });

  return {
    // Running totals of each post: the plugin computes what a day brought. Followers are not in Buffer at all, so they are not here.
    async stats(links) {
      const { at, posts: rows } = await read(links);
      const of = (link) => rows.filter(({ channel }) => channel === link).map(({ id, at: sentAt, views, reach, likes, comments, shares, saves }) => ({ id, at: sentAt, ...Object.fromEntries(Object.entries({ views, reach, likes, comments, shares, saves }).filter(([, value]) => value !== undefined)) }));
      return { rows: [], limited: false, totals: Object.fromEntries(links.map((link) => [link, of(link)])), at: Object.fromEntries(links.map((link) => [link, at])) };
    },
    insights: async (link, from, to) => (await read([link])).posts.filter((row) => row.channel === link && row.at && row.at.slice(0, 10) >= from && row.at.slice(0, 10) <= to).map(({ channel: _channel, ...row }) => row),
  };
}
