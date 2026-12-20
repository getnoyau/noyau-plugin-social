// TwitterAPIs (twitterapis.com): public figures of X accounts. Every call is billed, so lib/paid.js limits them.
import { each, number, reader, sum } from "./read.js";

export default {
  id: "twitterapis",
  name: "TwitterAPIs",
  site: "https://twitterapis.com",
  description: "Public figures of X accounts, read only. The service bills each read: one a day for each account at most.",
  networks: ["x"],
  can: ["stats"],
  byHandle: true,
  paid: true,
  credential: { label: "API key", hint: "Create one in TwitterAPIs. Its balance pays for each read. Noyau seals it and never shows it again." },

  connect(ctx, key) {
    const { get, fail } = reader(ctx, {
      name: "TwitterAPIs", credential: "API key", base: "https://api.twitterapis.com", headers: { authorization: `Bearer ${key}` },
      codeOf: (status) => (status === 503 ? "busy" : null),
      messages: { access: "Your TwitterAPIs balance does not cover this read, or the key lacks access.", busy: "TwitterAPIs has no capacity right now. The last figures are kept, and the next update will try again." },
    });
    return {
      // Free: it only tells the balance.
      verify: () => get("/account/me"),
      accounts: async () => [],
      stats: (handles, _from, to) => each(handles, async (username, { row, posts, optional }) => {
        const { user } = await get("/twitter/user/info", { username });
        if (!user) throw fail("gone");
        row(to, { followers: number(user.followers_count) });
        const reply = await optional(() => get("/twitter/user/tweets", { username }));
        if (reply) posts((reply.tweets || []).filter((item) => !item.is_retweet && !item.is_reply).map((item) => ({
          id: item.id, at: item.created_at || null, views: number(item.view_count), likes: number(item.favorite_count), comments: number(item.reply_count),
          shares: sum(item.retweet_count, item.quote_count), saves: number(item.bookmark_count),
        })));
      }),
    };
  },
};
