// Buffer (buffer.com): publishing, files and the results of the posts sent with it. It knows nothing of the followers of an account.
import { api, problem } from "./api.js";
import { channelsOf, NETWORKS } from "./channels.js";
import { figuresOf } from "./figures.js";
import { filesOf } from "./files.js";
import { postsOf } from "./posts.js";
import { publisher } from "./publish.js";

export default {
  id: "buffer",
  name: "Buffer",
  site: "https://buffer.com",
  description: "Scheduled posts, and the results of the posts sent with Buffer. It does not give the number of followers.",
  networks: NETWORKS,
  can: ["publish", "media", "stats", "insights"],
  followers: false,
  credential: { label: "API key", hint: "Create one in Buffer, under Settings, API, and tick account:read, posts:read, posts:write, assets:read, assets:write and insightsRead. Noyau seals it and never shows it again." },

  connect(ctx, key) {
    const ask = api(ctx, key);
    const channels = channelsOf(ctx, ask);
    const posts = postsOf(ctx, ask);
    const files = filesOf(ctx, key, ask);
    return {
      verify: channels.verify,
      accounts: channels.accounts,
      ...publisher(ctx, ask, channels, posts, files),
      ...figuresOf(ctx, channels, posts),
      // Buffer keeps files by organization: the one of the chosen accounts, or the first that has channels.
      async upload(file, { links = [] } = {}) {
        const { all } = await channels.read();
        const channel = all.find(({ id }) => links.includes(id)) || all.find(({ locked }) => !locked);
        if (!channel) throw problem("Connect an account in Buffer first.", "account");
        return files.upload(file, channel.organization);
      },
    };
  },
};
