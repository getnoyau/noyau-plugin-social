// Instagram's official API, read only, with the two tokens Meta gives. The token itself says which one it is, and is never sent to the host of the other:
// - Instagram Login, for apps made before Unified Login: one token, one professional account, on graph.instagram.com.
// - Unified Login, the only one for a new app: a token of the business portfolio, on graph.facebook.com, for every account it shares. There, /me is not an account.
// An account has the same id in both: `user_id` in the first, `id` in the second. developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/migration-guide
import { addDays, dayOf } from "../stats.js";
import { metaCode } from "./meta.js";
import { each, number, reader, some } from "./read.js";

const LOGIN = { base: "https://graph.instagram.com", version: "/v25.0", rights: "instagram_business_basic and instagram_business_manage_insights" };
const UNIFIED = { base: "https://graph.facebook.com", version: "/v27.0", rights: "instagram_basic and instagram_manage_insights" };
// Meta does not document this prefix for Unified Login: it is the one of every token of graph.facebook.com.
const isUnified = (token) => token.startsWith("EAA");
const PROFILE = "username,name,followers_count,media_count";
const DAYS_MAX = 30;
const AT_ONCE = 5;
// Instagram's names of the daily figures of an account, and this plugin's.
const METRICS = { views: "views", reach: "reach", likes: "likes", comments: "comments", shares: "shares", saves: "saves" };

function open(ctx, token) {
  const { base, version, rights } = isUnified(token) ? UNIFIED : LOGIN;
  const lacking = `This Instagram token lacks a permission: it needs ${rights}. Create another one with both and enter it in Connections.`;
  const { get, fail } = reader(ctx, {
    name: "Instagram", credential: "access token", base, headers: { authorization: `Bearer ${token}` }, codeOf: metaCode,
    messages: { access: lacking, rights: lacking, none: "This token gives no Instagram account. Create it with Unified Login and choose the Instagram account to share. The token of a Facebook Page does not work here." },
  });
  return { get, fail, version };
}

export default {
  id: "instagram",
  name: "Instagram",
  site: "https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started",
  description: "Official figures of your Instagram professional accounts, read only.",
  networks: ["instagram"],
  can: ["stats"],
  creates: true,
  missing: "The Instagram token is not for this account",
  credential: { label: "Access token", hint: "With Unified Login, for every new Meta app: instagram_basic and instagram_manage_insights. With Instagram Login, for an older app: instagram_business_basic and instagram_business_manage_insights. If Meta also asks for the right to manage messages, Social never uses it. Noyau seals the token and never shows it again." },

  connect(ctx, token) {
    const { get, fail, version } = open(ctx, token);
    const unified = isUnified(token);
    const pathOf = (id) => (unified ? `${version}/${encodeURIComponent(id)}` : `${version}/me`);
    let asked;
    const me = () => (asked ||= get(pathOf(), { fields: `user_id,${PROFILE}` }));
    // The accounts shared with the token. A token of Facebook has no such list.
    async function shared() {
      const { data = [] } = await get(`${version}/me/assigned_instagram_accounts`, { fields: "id,username", limit: 100 }).catch((failure) => { throw failure.code === "refused" ? fail("none") : failure; });
      if (!data.length) throw fail("none");
      return data;
    }
    const accounts = () => (unified ? (asked ||= shared()) : me().then((item) => [item]));
    // Every figure of one day in one request. `names` shrinks to the figures Instagram accepts for this account.
    async function day(id, date, names) {
      const since = Date.parse(date) / 1000;
      const { data = [] } = await get(`${pathOf(id)}/insights`, { metric: names.join(","), period: "day", metric_type: "total_value", since, until: Math.min(since + 86_400, Math.floor(Date.now() / 1000)) });
      return Object.fromEntries(data.filter(({ name }) => METRICS[name]).map(({ name, total_value: total }) => [METRICS[name], number(total?.value)]));
    }
    return {
      // The right to the figures is not told with the list: ask for one. Only a right that is missing refuses the token.
      async verify() {
        const [first] = await accounts();
        if (unified) await day(first.id, addDays(dayOf(Date.now()), -1), ["views"]).catch((failure) => { if (["key", "access"].includes(failure.code)) throw failure; });
      },
      accounts: async () => (await accounts()).map((item) => ({ id: String(item.user_id || item.id), network: "instagram", handle: item.username || "", name: item.name || item.username || "", group: null, followers: number(item.followers_count), lost: false })),
      stats: (ids, from, to) => each(ids, async (id, { row, optional }) => {
        const { followers_count: followers, media_count: posts } = await (unified ? get(pathOf(id), { fields: PROFILE }) : me());
        row(to, { followers: number(followers), posts: number(posts) });
        let names = Object.keys(METRICS);
        let today = null;
        try { today = await day(id, to, names); } catch (failure) {
          if (failure.code !== "refused" && failure.code !== "access") { await optional(() => { throw failure; }); return; }
          // One figure this account does not have refuses them all: ask for each alone.
          const codes = [];
          const alone = await some(names, AT_ONCE, (name) => optional(() => day(id, to, [name]).catch((reason) => { codes.push(reason.code); throw reason; })));
          if (codes.length === names.length && codes.every((code) => code === "access")) throw fail("rights");
          names = names.filter((_, index) => alone[index]);
          today = Object.assign({}, ...alone.filter(Boolean));
        }
        row(to, today);
        const oldest = [from, addDays(to, 1 - DAYS_MAX)].sort()[1];
        const dates = [];
        for (let date = addDays(to, -1); names.length && date >= oldest; date = addDays(date, -1)) dates.push(date);
        const days = await some(dates, AT_ONCE, (date) => optional(() => day(id, date, names)));
        days.forEach((values, index) => { if (values) row(dates[index], values); });
      }),
    };
  },

  // A token of Instagram Login lives 60 days and can be renewed from its second day on. The life of the other is chosen in Meta's dashboard, without end by default.
  async renew(ctx, token, now) {
    if (isUnified(token)) return null;
    const reply = await open(ctx, token).get("/refresh_access_token", { grant_type: "ig_refresh_token" });
    return typeof reply.access_token === "string" && number(reply.expires_in) ? { key: reply.access_token, expiresAt: now + reply.expires_in * 1000 } : null;
  },
};
