// Zernio (zernio.com): figures, publishing, files and recent posts of the accounts connected there.
import { NETWORK_IDS } from "../../networks.js";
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

export default {
  id: "zernio",
  name: "Zernio",
  site: "https://zernio.com",
  description: "Figures, scheduled posts and recent posts of the accounts you connected in Zernio.",
  networks: NETWORK_IDS,
  can: ["stats", "publish", "media", "posts"],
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
    };
  },
};
