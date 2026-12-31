// Zernio (zernio.com): figures, publishing, files and recent posts of the accounts connected there.
import { READ_NETWORK_IDS } from "../../networks.js";
import { metricValues, networkOf, zernio } from "./api.js";
import { upload } from "./media.js";
import { publisher } from "./publish.js";

const account = (item, names) => ({
  id: item.id, network: networkOf(item.platform), handle: item.username || "", name: item.displayName || item.username || "",
  group: item.profile?.name || names.get(item.profileId) || null, followers: item.followersCount ?? null,
  lost: item.needsReconnection === true || item.status === "disconnected",
});
const post = ({ id, message, title, createdTime, permalink, picture, mediaType }) => ({
  id: String(id), text: String(message || title || ""), at: createdTime || null, url: permalink || null, picture: picture || null,
  kind: /video|reel/i.test(mediaType || "") ? "video" : /carousel|album/i.test(mediaType || "") ? "album" : "image",
});

const FORMATS = [["video", /video|reel/i], ["carousel", /carousel|album/i], ["image", /image|photo|gif/i]];
function formatOf({ mediaType, mediaProductType, mediaItems = [] } = {}) {
  const named = FORMATS.find(([, pattern]) => pattern.test(`${mediaType || ""} ${mediaProductType || ""}`))?.[0];
  if (mediaItems.length > 1 && named !== "video") return "carousel";
  return named || (mediaItems.length ? (/video/i.test(mediaItems[0].type) ? "video" : "image") : "text");
}
// Paid delivery would hide what works on its own, so promoted posts are left out.
const measured = ({ externalPostId, postId, platformPostId, platformPostUrl, publishedAt, isAd, metrics, post: content }) => (isAd ? [] : [{
  id: String(externalPostId || postId || platformPostId), at: publishedAt || null, url: /^https:\/\//.test(platformPostUrl || "") ? platformPostUrl : null,
  text: String(content?.content || ""), format: formatOf(content || {}), ...metricValues(metrics || {}),
}]);
const INSIGHT_METRICS = "views,impressions,reach,likes,comments,shares,saves";
const SOUND_NETWORKS = ["instagram", "tiktok"];

export default {
  id: "zernio",
  name: "Zernio",
  site: "https://zernio.com",
  description: "Figures, scheduled posts and recent posts of the accounts you connected in Zernio.",
  networks: READ_NETWORK_IDS,
  can: ["stats", "publish", "media", "posts", "insights", "trends"],
  // Noyau has an agent that knows how to create this key: "create" in noyau-plugin.json.
  creates: true,
  credential: { label: "API key", hint: "Create one in Zernio: read access for figures, write access to posts to schedule them. Noyau seals it and never shows it again." },

  connect(ctx, key, options) {
    const client = zernio(ctx, key, options);
    return {
      verify: () => client.profiles(),
      async accounts() {
        const accounts = await client.accounts();
        const profiles = accounts.some(({ profile }) => !profile) ? await client.profiles() : [];
        const names = new Map(profiles.map(({ id, name }) => [id, name]));
        return accounts.map((item) => account(item, names)).filter(({ network }) => network);
      },
      async stats(ids, from, to) {
        const { rows, limited } = await client.daily(ids, from, to);
        return { rows: rows.map(({ accountId, date, metrics }) => ({ account: accountId, date, ...metricValues(metrics) })), limited };
      },
      ...publisher(client),
      upload: (file) => upload(ctx, client, file),
      async profile(id) {
        const { displayName, profilePicture } = await client.get(`/accounts/${encodeURIComponent(id)}`, {});
        return { name: displayName || null, avatar: profilePicture || null };
      },
      posts: async (id, limit) => ((await client.get(`/accounts/${encodeURIComponent(id)}/posts`, { limit })).data || []).map(post),
      insights: async (accountId, fromDate, toDate) => (await client.all("/metrics/posts", { accountId, fromDate, toDate, metrics: INSIGHT_METRICS, include: "post", syncStatus: "synced" })).flatMap(measured),
      // What the networks themselves call trending; null when this one gives nothing like it. Zernio's answer names a sound in more than one way.
      async sounds(id, network) {
        if (!SOUND_NETWORKS.includes(network)) return null;
        const { data = [] } = await client.get(`/accounts/${encodeURIComponent(id)}/sounds`, {});
        return data.map((item) => ({ id: String(item.audioId || item.soundId || item.id || item.clipId || ""), title: String(item.title || item.name || ""), by: String(item.artist || item.artistName || item.author || ""), url: [item.url, item.permalink, item.previewUrl].find((url) => /^https:\/\//.test(url || "")) || null })).filter(({ title }) => title);
      },
      // Meta allows 30 different hashtags a week for each Instagram account.
      async hashtag(id, network, tag) {
        if (network !== "instagram") return null;
        const { topMedia = [] } = await client.get(`/accounts/${encodeURIComponent(id)}/hashtags/${encodeURIComponent(tag)}`, { limit: 25 });
        return topMedia.map((item) => ({ id: String(item.id), text: String(item.caption || ""), at: item.timestamp, url: item.permalink, score: (item.likeCount || 0) + (item.commentsCount || 0), format: formatOf({ mediaType: item.mediaType, mediaProductType: item.mediaProductType }) })).filter(({ at, url }) => at && url);
      },
    };
  },
};
