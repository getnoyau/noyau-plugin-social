// Facebook Pages through the Graph API: the Pages a token manages. Read only.
import { metaCode } from "./meta.js";
import { each, number, reader, some } from "./read.js";

const BASE = "https://graph.facebook.com/v25.0";
const PAGE = "id,name,username,followers_count,fan_count";
const COUNTS = "likes.summary(true).limit(0),comments.summary(true).limit(0)";
const REELS_WITH_PLAYS = 25;
const AT_ONCE = 5;

const open = (ctx, token) => reader(ctx, {
  name: "Facebook", credential: "access token", base: BASE, headers: { authorization: `Bearer ${token}` }, codeOf: metaCode,
  messages: { gone: "This Facebook token does not manage this Page. Enter the token of someone who manages it.", access: "This Facebook token does not manage a Page, or lacks the permissions pages_show_list, pages_read_engagement and read_insights." },
});
const counts = (item) => ({ at: item.created_time || null, likes: number(item.likes?.summary?.total_count), comments: number(item.comments?.summary?.total_count) });

export default {
  id: "facebook",
  name: "Facebook",
  site: "https://developers.facebook.com/docs/pages-api",
  description: "Official figures of the Facebook Pages you manage, read only.",
  networks: ["facebook"],
  can: ["stats"],
  creates: true,
  missing: "The Facebook token does not manage this Page",
  credential: { label: "Access token", hint: "The token of a Page, or of a person who manages it, with the permissions pages_show_list, pages_read_engagement and read_insights. Choose a long-lived one. Noyau seals it and never shows it again." },

  connect(ctx, token) {
    const { get, fail } = open(ctx, token);
    let asked;
    // A person's token lists their Pages, each with its own token. A Page's token has no such list: it is the Page.
    async function read() {
      let listed;
      try { listed = await get("/me/accounts", { fields: `${PAGE},access_token`, limit: 100 }); } catch (failure) {
        if (failure.code !== "refused") throw failure;
        return [{ page: await get("/me", { fields: PAGE }), client: get }];
      }
      const pages = (listed.data || []).filter((page) => page.access_token);
      if (!pages.length) throw fail("access");
      return pages.map((page) => ({ page, client: open(ctx, page.access_token).get }));
    }
    const pages = () => (asked ||= read());

    async function reels(client, id, optional) {
      const { data = [] } = await client(`/${id}/video_reels`, { fields: `id,created_time,${COUNTS}`, limit: 50 });
      const plays = await some(data.slice(0, REELS_WITH_PLAYS), AT_ONCE, (reel) => optional(() => client(`/${encodeURIComponent(reel.id)}/video_insights`, { metric: "blue_reels_play_count,post_video_social_actions" })));
      return data.map((reel, index) => {
        const value = (name) => plays[index]?.data?.find((item) => item.name === name)?.values?.[0]?.value;
        return { id: reel.id, ...counts(reel), views: number(value("blue_reels_play_count")), shares: number(value("post_video_social_actions")?.SHARE) };
      });
    }

    return {
      verify: pages,
      accounts: async () => (await pages()).map(({ page }) => ({ id: String(page.id), network: "facebook", handle: page.username || String(page.id), name: page.name || "", group: page.username ? null : page.name || null, followers: number(page.followers_count) ?? number(page.fan_count), lost: false })),
      stats: (ids, _from, to) => each(ids, async (id, { row, posts, optional }) => {
        const found = (await pages()).find(({ page }) => String(page.id) === id);
        if (!found) throw fail("gone");
        row(to, { followers: number(found.page.followers_count) ?? number(found.page.fan_count) });
        const videos = await optional(() => reels(found.client, id, optional));
        const written = await optional(() => found.client(`/${id}/published_posts`, { fields: `id,created_time,permalink_url,shares,${COUNTS}`, limit: 50 }));
        // A reel is also in the list of posts, under another id: count it once.
        const isReel = ({ permalink_url: url }) => /\/(?:reel|videos)\/(?:[^/]+\/)*(\d+)/.exec(url || "")?.[1];
        const reelIds = new Set((videos || []).map((reel) => String(reel.id)));
        const others = (written?.data || []).filter((item) => !reelIds.has(isReel(item)));
        if (videos || written) posts([...(videos || []), ...others.map((item) => ({ id: item.id, ...counts(item), shares: number(item.shares?.count) ?? 0 }))]);
      }),
    };
  },
};
