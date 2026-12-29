// Facebook Pages through the Graph API: the Pages a token manages. Publishing is in facebook-publish.js.
import { outbox } from "../outbox.js";
import { AHEAD_DAYS, publisher } from "./facebook-publish.js";
import { metaCode, metaDetail } from "./meta.js";
import { forgetRights, publishRights } from "./publish-right.js";
import { each, number, reader, some } from "./read.js";

const API = "https://graph.facebook.com";
const BASE = `${API}/v25.0`;
const PUBLISH = "/v27.0";
const PAGE = "id,name,username,followers_count,fan_count";
const COUNTS = "likes.summary(true).limit(0),comments.summary(true).limit(0)";
const REELS_WITH_PLAYS = 25;
const AT_ONCE = 5;

const open = (ctx, token, base = BASE) => reader(ctx, {
  name: "Facebook", credential: "access token", base, headers: { authorization: `Bearer ${token}` }, codeOf: metaCode, detailOf: metaDetail,
  messages: { gone: "This Facebook token does not manage this Page. Enter the token of someone who manages it.", access: "This Facebook token does not manage a Page, or lacks the permissions pages_show_list, pages_read_engagement and read_insights." },
});
const counts = (item) => ({ at: item.created_time || null, likes: number(item.likes?.summary?.total_count), comments: number(item.comments?.summary?.total_count) });

export default {
  id: "facebook",
  name: "Facebook",
  site: "https://developers.facebook.com/docs/pages-api",
  description: "Official figures of the Facebook Pages you manage. Also publishes the texts, links, photos and reels you schedule, when the key has that right.",
  networks: ["facebook"],
  can: ["stats", "publish"],
  holds: true,
  handsOver: true,
  asksRight: true,
  publishNote: "This key can publish. While your Meta app is in Development mode, only people with a role on it see the posts.",
  publishHint: "To publish, create a key that also has the right to publish, and replace this one in Connections.",
  timeNote: `Facebook receives it in advance and publishes it itself, even when this computer is off. It takes posts ${AHEAD_DAYS} days ahead: a later one is given to it then, while Noyau is running. One less than 10 minutes away can go out up to 15 minutes late, while Noyau is running.`,
  creates: true,
  missing: "The Facebook token does not manage this Page",
  credential: { label: "Access token", hint: "The token of a Page, or of a person who manages it, with the permissions pages_show_list, pages_read_engagement and read_insights. To publish too, add pages_manage_posts. Choose a long-lived one. Noyau seals it and never shows it again." },

  connect(ctx, token) {
    const { get, fail } = open(ctx, token);
    let asked;
    // A person's token lists their Pages, each with its own token. A Page's token has no such list: it is the Page.
    async function read() {
      let listed;
      try { listed = await get("/me/accounts", { fields: `${PAGE},access_token,tasks`, limit: 100 }); } catch (failure) {
        if (failure.code !== "refused") throw failure;
        return [{ page: await get("/me", { fields: PAGE }), client: get, token }];
      }
      const pages = (listed.data || []).filter((page) => page.access_token);
      if (!pages.length) throw fail("access");
      return pages.map((page) => ({ page, client: open(ctx, page.access_token).get, token: page.access_token }));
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

    let allowed;
    const mayPost = () => (allowed ||= get("/me/permissions").then(({ data = [] }) => data.some(({ permission, status }) => permission === "pages_manage_posts" && status === "granted")));
    // Only a person's token says it. A Page's own token does not, and that is "not known".
    async function canPublish(id) {
      const { page } = (await pages()).find((item) => String(item.page.id) === id);
      if (!page.access_token || !Array.isArray(page.tasks)) return null;
      return page.tasks.includes("CREATE_CONTENT") && mayPost();
    }
    const pageOf = async (id) => {
      const found = (await pages()).find(({ page }) => String(page.id) === id);
      if (!found) throw fail("gone");
      return { ...open(ctx, found.token, `${API}${PUBLISH}`), token: found.token };
    };
    const { check, takesFile, send, there } = publisher(ctx, { version: PUBLISH, pageOf });
    const ready = async () => (await pages()).map(({ page }) => String(page.id));
    const rightsOf = async (items) => publishRights(ctx, "facebook", items.map(({ page }) => String(page.id)), canPublish);

    return {
      ...outbox(ctx, { id: "facebook", name: "Facebook", ready, send, there }),
      check, takesFile,
      async verify() { await pages(); await forgetRights(ctx, "facebook"); },
      accounts: async () => { const items = await pages(); const rights = await rightsOf(items); return items.map(({ page }) => ({ id: String(page.id), network: "facebook", handle: page.username || String(page.id), name: page.name || "", group: page.username ? null : page.name || null, followers: number(page.followers_count) ?? number(page.fan_count), lost: false, publishes: rights.get(String(page.id)) })); },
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
