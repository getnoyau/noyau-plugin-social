// The official X API with a bearer token: public figures of X accounts. Every post read is billed, so lib/paid.js limits them.
import { each, number, reader, sum } from "./read.js";

const POSTS = 20;

export default {
  id: "x",
  name: "X",
  site: "https://developer.x.com",
  description: `Official public figures of X accounts, read only. X bills each read: one a day for each account at most, with its last ${POSTS} posts.`,
  networks: ["x"],
  can: ["stats"],
  byHandle: true,
  paid: true,
  creates: true,
  credential: { label: "Bearer token", hint: "From your app in the X developer portal. The credits of that app pay for each read. Noyau seals it and never shows it again." },

  connect(ctx, token) {
    const { get, fail } = reader(ctx, {
      name: "X", credential: "bearer token", base: "https://api.x.com/2", headers: { authorization: `Bearer ${token}` },
      messages: { access: "X did not give these figures: your app has no prepaid credits left, or no access to them. Buy credits in the X console, at console.x.com." },
    });
    return {
      // Reads no profile and no post. An app may lack access to it and still read both.
      async verify() { try { await get("/usage/tweets"); } catch (failure) { if (failure.code !== "access" && failure.code !== "gone") throw failure; } },
      accounts: async () => [],
      stats: (handles, _from, to) => each(handles, async (username, { row, posts, optional }) => {
        const { data: user } = await get(`/users/by/username/${encodeURIComponent(username)}`, { "user.fields": "public_metrics" });
        if (!user) throw fail("gone");
        row(to, { followers: number(user.public_metrics?.followers_count), posts: number(user.public_metrics?.tweet_count) });
        const reply = await optional(() => get(`/users/${encodeURIComponent(user.id)}/tweets`, { max_results: POSTS, "tweet.fields": "created_at,public_metrics", exclude: "retweets,replies" }));
        if (reply) posts((reply.data || []).map(({ id, created_at: at, public_metrics: item = {} }) => ({
          id, at: at || null, views: number(item.impression_count), likes: number(item.like_count), comments: number(item.reply_count),
          shares: sum(item.retweet_count, item.quote_count), saves: number(item.bookmark_count),
        })));
      }),
    };
  },
};
