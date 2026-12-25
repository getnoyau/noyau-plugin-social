// YouTube Data API with a key: the public figures of any channel. Each channel costs 3 of the 10,000 daily units.
import { each, number, reader } from "./read.js";

const codeOf = (status, body) => {
  const { errors = [], details = [] } = body?.error || {};
  const reasons = [...errors, ...details].map(({ reason }) => reason);
  if (reasons.includes("API_KEY_INVALID") || reasons.includes("keyInvalid")) return "key";
  if (reasons.some((reason) => /quota|rateLimit/i.test(reason || ""))) return "busy";
  return status === 400 ? "refused" : null;
};

// "channel/UC…", "user/name" or the @handle. YouTube has no request for the old "c/name" addresses.
const channelQuery = (handle) => {
  const [kind, name] = handle.includes("/") ? handle.split("/") : ["handle", handle];
  return { channel: { id: name }, user: { forUsername: name }, handle: { forHandle: name } }[kind] || null;
};

export default {
  id: "youtube",
  name: "YouTube",
  site: "https://console.cloud.google.com/apis/library/youtube.googleapis.com",
  description: "Official public figures of YouTube channels, read only.",
  networks: ["youtube"],
  can: ["stats"],
  byHandle: true,
  // Noyau has an agent that knows how to create this key: "create" in noyau-plugin.json.
  creates: true,
  credential: { label: "API key", hint: "Create one in Google Cloud with the YouTube Data API v3 turned on. It is free, and no sign-in to YouTube is needed. Noyau seals it and never shows it again." },

  connect(ctx, key) {
    const { get, fail } = reader(ctx, {
      name: "YouTube", credential: "API key", base: "https://www.googleapis.com/youtube/v3", headers: { "x-goog-api-key": key }, codeOf,
      messages: { access: "This API key cannot read YouTube. Turn on the YouTube Data API v3 for it in Google Cloud.", busy: "The daily quota of this YouTube API key is used up. The last figures are kept, and the next update will try again.", gone: "YouTube does not know this channel. Enter its @handle in Accounts." },
    });
    return {
      verify: () => get("/i18nLanguages", { part: "id" }),
      accounts: async () => [],
      stats: (handles, _from, to) => each(handles, async (handle, { row, posts, optional }) => {
        const query = channelQuery(handle);
        const channel = query && (await get("/channels", { part: "statistics,contentDetails", ...query })).items?.[0];
        if (!channel) throw fail("gone");
        const { subscriberCount, hiddenSubscriberCount, videoCount } = channel.statistics || {};
        row(to, { followers: hiddenSubscriberCount ? null : number(subscriberCount), posts: number(videoCount) });
        const uploads = channel.contentDetails?.relatedPlaylists?.uploads;
        if (!uploads || number(videoCount) === 0) return;
        const videos = await optional(async () => {
          const { items = [] } = await get("/playlistItems", { part: "contentDetails", maxResults: 50, playlistId: uploads });
          const ids = items.map(({ contentDetails }) => contentDetails?.videoId).filter(Boolean);
          return ids.length ? (await get("/videos", { part: "statistics,snippet", id: ids.join(",") })).items || [] : [];
        });
        if (videos) posts(videos.map(({ id, snippet, statistics = {} }) => ({ id, at: snippet?.publishedAt || null, views: number(statistics.viewCount), likes: number(statistics.likeCount), comments: number(statistics.commentCount) })));
      }),
    };
  },
};
