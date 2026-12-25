// Instagram API with Instagram Login: one token, one professional account. Read only.
import { addDays } from "../stats.js";
import { metaCode } from "./meta.js";
import { each, number, reader, some } from "./read.js";

const HOST = "https://graph.instagram.com";
const VERSION = "/v25.0";
const DAYS_MAX = 30;
const AT_ONCE = 5;
// Instagram's names of the daily figures of an account, and this plugin's.
const METRICS = { views: "views", reach: "reach", likes: "likes", comments: "comments", shares: "shares", saves: "saves" };

const open = (ctx, token) => reader(ctx, { name: "Instagram", credential: "access token", base: HOST, headers: { authorization: `Bearer ${token}` }, codeOf: metaCode });

export default {
  id: "instagram",
  name: "Instagram",
  site: "https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login",
  description: "Official figures of one Instagram professional account, read only.",
  networks: ["instagram"],
  can: ["stats"],
  creates: true,
  missing: "The Instagram token belongs to another account",
  credential: { label: "Access token", hint: "From the Instagram API with Instagram Login, with the permissions instagram_business_basic and instagram_business_manage_insights. Noyau seals it, renews it before its 60 days end, and never shows it again." },

  connect(ctx, token) {
    const { get } = open(ctx, token);
    let asked;
    const me = () => (asked ||= get(`${VERSION}/me`, { fields: "user_id,username,name,followers_count,media_count" }));
    // Every figure of one day in one request. `names` shrinks to the figures Instagram accepts for this account.
    async function day(date, names) {
      const since = Date.parse(date) / 1000;
      const { data = [] } = await get(`${VERSION}/me/insights`, { metric: names.join(","), period: "day", metric_type: "total_value", since, until: Math.min(since + 86_400, Math.floor(Date.now() / 1000)) });
      return Object.fromEntries(data.filter(({ name }) => METRICS[name]).map(({ name, total_value: total }) => [METRICS[name], number(total?.value)]));
    }
    return {
      verify: me,
      accounts: async () => [await me()].map((item) => ({ id: String(item.user_id || item.id), network: "instagram", handle: item.username || "", name: item.name || item.username || "", group: null, followers: number(item.followers_count), lost: false })),
      stats: (ids, from, to) => each(ids, async (_id, { row, optional }) => {
        const { followers_count: followers, media_count: posts } = await me();
        row(to, { followers: number(followers), posts: number(posts) });
        let names = Object.keys(METRICS);
        let today = null;
        try { today = await day(to, names); } catch (failure) {
          if (failure.code !== "refused" && failure.code !== "access") { await optional(() => { throw failure; }); return; }
          // One figure this account does not have refuses them all: ask for each alone.
          const alone = await some(names, AT_ONCE, (name) => optional(() => day(to, [name])));
          names = names.filter((_, index) => alone[index]);
          today = Object.assign({}, ...alone.filter(Boolean));
        }
        row(to, today);
        const oldest = [from, addDays(to, 1 - DAYS_MAX)].sort()[1];
        const dates = [];
        for (let date = addDays(to, -1); names.length && date >= oldest; date = addDays(date, -1)) dates.push(date);
        const days = await some(dates, AT_ONCE, (date) => optional(() => day(date, names)));
        days.forEach((values, index) => { if (values) row(dates[index], values); });
      }),
    };
  },

  // A token lives 60 days and can be renewed from its second day on.
  async renew(ctx, token, now) {
    const reply = await open(ctx, token).get("/refresh_access_token", { grant_type: "ig_refresh_token" });
    return typeof reply.access_token === "string" && number(reply.expires_in) ? { key: reply.access_token, expiresAt: now + reply.expires_in * 1000 } : null;
  },
};
