// Facebook Pages through the Graph API: the Pages a token manages. Its posts are in facebook-posts.js, publishing in facebook-publish.js.
import { outbox } from "../outbox.js";
import { measured, pageDays, recent, reelFigures, reels, withoutReels, written, writtenFigures } from "./facebook-posts.js";
import { AHEAD_DAYS, publisher } from "./facebook-publish.js";
import { metaCode, metaDetail } from "./meta.js";
import { forgetRights, publishRights } from "./publish-right.js";
import { each, number, reader, some } from "./read.js";

const API = "https://graph.facebook.com";
const BASE = `${API}/v25.0`;
const PUBLISH = "/v27.0";
const PAGE = "id,name,username,followers_count,fan_count";
const AT_ONCE = 5;
// The permissions whose targets are the Pages a token reads, and how many of these Pages are read at most.
const PAGE_RIGHTS = ["pages_show_list", "pages_read_engagement"];
const POSTING = "pages_manage_posts";
const PAGES_MAX = 25;
const PASSING = ["busy", "down"];

const open = (ctx, token, base = BASE) => reader(ctx, {
  name: "Facebook", credential: "access token", base, headers: { authorization: `Bearer ${token}` }, codeOf: metaCode, detailOf: metaDetail,
  messages: { gone: "This Facebook token does not manage this Page. Enter the token of someone who manages it.", access: "This Facebook token does not manage a Page, or lacks the permissions pages_show_list, pages_read_engagement and read_insights." },
});

export default {
  id: "facebook",
  name: "Facebook",
  site: "https://developers.facebook.com/docs/pages-api",
  description: "Official figures and recent posts of the Facebook Pages you manage. Also publishes the texts, links, photos and reels you schedule, when the key has that right.",
  networks: ["facebook"],
  can: ["stats", "publish", "posts", "insights"],
  holds: true,
  handsOver: true,
  asksRight: true,
  publishNote: "This key can publish. While your Meta app is in Development mode, only people with a role on it see the posts.",
  publishHint: "To publish, create a key that also has the right to publish, and replace this one in Connections.",
  unsaidNote: (count) => `Facebook does not say whether this key can publish on ${count > 1 ? "these Pages" : "this Page"}. Your first post will tell.`,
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
      if (!pages.length) return listed.data?.length ? noPage() : ofPortfolio();
      return pages.map(withToken);
    }
    const withToken = (page) => ({ page, client: open(ctx, page.access_token).get, token: page.access_token });
    const noPage = () => { throw fail("access"); };
    // A Page of a business portfolio is not in the list, unless the token also manages the business. The token itself names it, and the Page is then read by its id.
    // Meta takes a token to check only in the address. A Page that does not answer now is kept with its failure, so that nothing says it is lost.
    async function ofPortfolio() {
      const { data: known = {} } = await get("/debug_token", { input_token: token }).catch((failure) => { throw ["refused", "gone"].includes(failure.code) ? fail("access") : failure; });
      if (known.is_valid === false) throw fail("key");
      const rights = Array.isArray(known.granular_scopes) ? known.granular_scopes.filter(Boolean) : [];
      const targets = (scope) => rights.filter((right) => right.scope === scope).flatMap((right) => (Array.isArray(right.target_ids) ? right.target_ids : []));
      const ids = [...new Set(PAGE_RIGHTS.flatMap(targets))].filter((id) => typeof id === "string" && /^\d{1,32}$/.test(id)).slice(0, PAGES_MAX);
      const posting = rights.find(({ scope }) => scope === POSTING);
      const mayTarget = (id) => (posting?.target_ids ? targets(POSTING).includes(id) : Boolean(posting) || Boolean(known.scopes?.includes(POSTING)));
      const read = await some(ids, AT_ONCE, async (id) => {
        try {
          const page = await get(`/${id}`, { fields: `${PAGE},access_token` });
          return page.access_token && String(page.id) === id ? { ...withToken(page), mayPost: mayTarget(id) ? null : false } : null;
        } catch (failure) {
          if (!failure.statusCode) throw failure;
          return { id, failure };
        }
      });
      const found = read.filter((item) => item?.page);
      const away = read.filter((item) => PASSING.includes(item?.failure?.code));
      if (found.length) return Object.assign(found, { away });
      throw away[0]?.failure || read.find((item) => item?.failure?.code === "key")?.failure || fail("access");
    }
    const pages = () => (asked ||= read());

    let allowed;
    const mayPost = () => (allowed ||= get("/me/permissions").then(({ data = [] }) => data.some(({ permission, status }) => permission === "pages_manage_posts" && status === "granted")));
    // Only a person's token says it. A Page's own token does not, and that is "not known".
    async function canPublish(id) {
      const { page, mayPost: known } = (await pages()).find((item) => String(item.page.id) === id);
      if (known !== undefined) return known;
      if (!page.access_token || !Array.isArray(page.tasks)) return null;
      return page.tasks.includes("CREATE_CONTENT") && mayPost();
    }
    const named = async (id) => {
      const all = await pages();
      const found = all.find(({ page }) => String(page.id) === id);
      const failure = !found && all.away?.find((item) => item.id === id)?.failure;
      // "down", also for a limit: the other Pages answered, and are still read.
      if (failure) throw Object.assign(new Error(failure.message), { code: "down", statusCode: failure.statusCode, status: failure.status, detail: failure.detail });
      if (!found) throw fail("gone");
      return found;
    };
    const pageOf = async (id) => {
      const found = await named(id);
      return { ...open(ctx, found.token, `${API}${PUBLISH}`), token: found.token };
    };
    const { check, takesFile, send, there } = publisher(ctx, { version: PUBLISH, pageOf });
    const away = async () => ((await pages()).away || []).map(({ id }) => id);
    const ready = async () => [...(await pages()).map(({ page }) => String(page.id)), ...await away()];
    const rightsOf = async (items) => publishRights(ctx, "facebook", items.map(({ page }) => String(page.id)), canPublish);

    return {
      ...outbox(ctx, { id: "facebook", name: "Facebook", ready, send, there }),
      check, takesFile, away,
      async verify() { await pages(); await forgetRights(ctx, "facebook"); },
      accounts: async () => { const items = await pages(); const rights = await rightsOf(items); return items.map(({ page, mayPost: known }) => ({ id: String(page.id), network: "facebook", handle: page.username || String(page.id), name: page.name || "", group: page.username ? null : page.name || null, followers: number(page.followers_count) ?? number(page.fan_count), lost: false, publishes: rights.get(String(page.id)), ...(known === null ? { neverSaid: true } : {}) })); },
      stats: (ids, _from, to) => each(ids, async (id, { row, posts, lacks, optional }) => {
        const { page, client } = await named(id);
        row(to, { followers: number(page.followers_count) ?? number(page.fan_count) });
        const { days, lacking } = await pageDays(client, page, to);
        for (const [date, values] of days) row(date, values);
        if (lacking) lacks(lacking);
        const videos = await optional(() => reels(client, id));
        const listed = await optional(() => written(client, id));
        if (!videos && !listed) return;
        const all = [...await reelFigures(client, videos || [], optional), ...withoutReels(listed || [], videos || []).map(writtenFigures)];
        // The views of the whole Page already hold those of its reels.
        const isWhole = [...days.values()].some((values) => "views" in values);
        posts(isWhole ? all.map(({ views: _views, ...rest }) => rest) : all);
      }),
      posts: async (id, limit) => recent((await named(id)).client, id, limit),
      insights: async (id, from, to) => measured((await named(id)).client, id, from, to),
      async profile(id) {
        const { page, client } = await named(id);
        const { picture } = await client(`/${id}`, { fields: "picture.type(large){url}" });
        return { name: page.name || null, avatar: picture?.data?.url || null };
      },
    };
  },
};
