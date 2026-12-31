// Threads' official API: one token of your own Meta app, one account. Publishing is in threads-publish.js.
// developers.facebook.com/documentation/threads/insights and .../threads/get-started
import { addDays, dayOf } from "../stats.js";
import { outbox } from "../outbox.js";
import { metaCode, metaDetail } from "./meta.js";
import { forgetRights, publishRights } from "./publish-right.js";
import { each, number, reader, some, sum } from "./read.js";
import { publisher } from "./threads-publish.js";

const API = "https://graph.threads.com";
const VERSION = "/v1.0";
const POSTING = "threads_content_publish";
const DAY_MS = 86_400_000;
const DAYS_MAX = 30;
const AT_ONCE = 5;
// Given for a period. Views come apart, day by day.
const TOTALS = ["likes", "replies", "reposts", "quotes"];
const LACKING = "This Threads token lacks a permission: it needs threads_basic and threads_manage_insights. Create another one with both and enter it in Connections.";

const open = (ctx, token) => reader(ctx, {
  name: "Threads", credential: "access token", base: API, headers: { authorization: `Bearer ${token}` }, codeOf: metaCode, detailOf: metaDetail,
  messages: { access: LACKING, rights: LACKING, none: "This token gives no Threads account. Create it in the Threads part of your Meta app, with the account of this project." },
});
const seconds = (date) => Date.parse(date) / 1000;

export default {
  id: "threads",
  name: "Threads",
  site: "https://developers.facebook.com/documentation/threads/get-started",
  description: "Official figures of your Threads account. Also publishes the texts, photos, videos and carousels you schedule, when the key has that right.",
  networks: ["threads"],
  can: ["stats", "publish"],
  holds: true,
  asksRight: true,
  publishHint: "To publish, create a key that also has threads_content_publish, and replace this one in Connections.",
  unsaidNote: () => "Social cannot confirm that this key can publish. Your first post will tell.",
  creates: true,
  missing: "The Threads token is not for this account",
  credential: { label: "Access token", hint: "The long-lived token of your Threads account, from your own Meta app, with threads_basic and threads_manage_insights. To publish too, add threads_content_publish. Noyau seals it and never shows it again." },

  connect(ctx, token) {
    const { get, post, fail } = open(ctx, token);
    let asked;
    const me = () => (asked ||= get(`${VERSION}/me`, { fields: "id,username,name" }).then((item) => {
      // Text only: these ids can be too large for a JavaScript number.
      if (typeof item.id !== "string" || !/^\d+$/.test(item.id)) throw fail("none");
      return item;
    }));
    const insights = async (id, params) => new Map(((await get(`${VERSION}/${id}/threads_insights`, params)).data || []).map((item) => [item.name, item]));
    const followersOf = async (id) => number((await insights(id, { metric: "followers_count" })).get("followers_count")?.total_value?.value);
    // Meta only takes a token to check in the address. Without the permission the answer is no; with it, only a post proves it.
    async function canPublish() {
      const { data: known = {} } = await get(`${VERSION}/debug_token`, { input_token: token });
      return Array.isArray(known.scopes) && !known.scopes.includes(POSTING) ? false : null;
    }
    // The views of each day. Meta gives the end of each one, in its own time zone: the day is the one that holds most of it.
    async function views(id, oldest, to) {
      const found = await insights(id, { metric: "views", since: seconds(oldest), until: Math.min(seconds(addDays(to, 1)), Math.floor(Date.now() / 1000)) });
      return (found.get("views")?.values || []).filter(({ end_time: end }) => Number.isFinite(Date.parse(end))).map(({ value, end_time: end }) => [dayOf(Date.parse(end) - DAY_MS / 2), number(value)]);
    }
    async function day(id, date) {
      const found = await insights(id, { metric: TOTALS.join(","), since: seconds(date), until: Math.min(seconds(date) + DAY_MS / 1000, Math.floor(Date.now() / 1000)) });
      const [likes, replies, reposts, quotes] = TOTALS.map((name) => number(found.get(name)?.total_value?.value));
      return { likes, comments: replies, shares: sum(reposts, quotes) };
    }
    const { check, prepare, send } = publisher({ get, post, version: VERSION });

    return {
      ...outbox(ctx, { id: "threads", name: "Threads", ready: async () => [(await me()).id], send, prepare }),
      check,
      // The right to the figures is not told with the account: ask for one. A limit or a failure of Meta does not refuse the token.
      async verify() {
        const { id } = await me();
        await followersOf(id).catch((failure) => { if (["key", "access"].includes(failure.code)) throw failure; });
        await forgetRights(ctx, "threads");
      },
      accounts: async () => {
        const { id, username, name } = await me();
        const publishes = (await publishRights(ctx, "threads", [id], canPublish)).get(id);
        return [{ id, network: "threads", handle: username || "", name: name || username || "", group: null, followers: null, lost: false, publishes, ...(publishes === null ? { neverSaid: true } : {}) }];
      },
      stats: (ids, from, to) => each(ids, async (id, { row, optional }) => {
        if ((await me()).id !== id) throw fail("gone");
        row(to, { followers: await followersOf(id) });
        const oldest = [from, addDays(to, 1 - DAYS_MAX)].sort()[1];
        const dates = [];
        for (let date = to; date >= oldest; date = addDays(date, -1)) dates.push(date);
        const seen = new Map(await optional(() => views(id, oldest, to)) || []);
        const days = await some(dates, AT_ONCE, (date) => optional(() => day(id, date)));
        dates.forEach((date, index) => row(date, { views: seen.get(date), ...days[index] }));
      }),
    };
  },

  // A long-lived token lives 60 days and can be renewed from its second day on.
  async renew(ctx, token, now) {
    const reply = await open(ctx, token).get("/refresh_access_token", { grant_type: "th_refresh_token" });
    return typeof reply.access_token === "string" && number(reply.expires_in) ? { key: reply.access_token, expiresAt: now + reply.expires_in * 1000 } : null;
  },
};
