// Publishing through Zernio. Another tool needs the same functions: check, schedule, change, cancel, find and list.
import { networkOfZernio, NETWORKS } from "./networks.js";
import { zernio } from "./zernio.js";

const STATUS = {
  draft: "draft", pending_approval: "approval", scheduled: "scheduled", publishing: "publishing",
  published: "published", partial: "failed", failed: "failed", cancelled: "cancelled",
};
const ISSUE_MAX = 300;
const PARALLEL = 8;
const fail = (message, code, statusCode = 422) => Object.assign(new Error(message), { code, statusCode });
// No answer, a server error or a request still in flight: the post may or may not exist.
const unclear = (status) => status === 0 || status === 408 || status >= 500;
const clean = (text) => String(text || "").replace(/\s+/g, " ").trim().slice(0, ISSUE_MAX);

function refusal({ status, body }) {
  const code = body?.error?.code;
  if (unclear(status)) return fail("Zernio did not confirm the request.", "unsure", 502);
  if (status === 401 && code !== "reconnect_required") return fail("Zernio refused the API key. Create a new one in Zernio and enter it again.", "zernio-key");
  if (code === "reconnect_required" || code === "account_restricted") return fail("One of these accounts must be reconnected in Zernio.", "account");
  if (code === "duplicate_content") return fail("The same text and media were already sent to one of these accounts in the last 24 hours.", "duplicate", 409);
  if (status === 409) return fail("Zernio is still handling the previous request. Try again in a moment.", "unsure", 409);
  if (status === 402) return fail("Your Zernio plan or balance does not cover this post.", "zernio-access");
  if (status === 403) return fail("This Zernio key cannot publish to one of these accounts. Create a key with write access to posts.", "zernio-access");
  if (status === 404) return fail("Zernio no longer knows this post or one of its accounts.", "gone", 404);
  if (status === 429) return fail("Zernio is limiting requests. Try again in a minute.", "zernio-busy", 429);
  if (code === "invalid_resource_state") return fail("This post is already published or being published.", "published", 409);
  return fail("Zernio refused this post. Check its text, media and accounts.", "refused");
}

const platformOptions = {
  // Without the owner's consent TikTok only accepts a post in its inbox, where the owner finishes it.
  tiktok: ({ tiktok }) => (tiktok && tiktok !== "inbox" ? { privacyLevel: tiktok === "private" ? "SELF_ONLY" : "PUBLIC_TO_EVERYONE", contentPreviewConfirmed: true, expressConsentGiven: true } : { draft: true }),
  youtube: ({ title, visibility }) => ({ ...(title ? { title } : {}), visibility: visibility || "public" }),
};

const bodyOf = (post) => ({
  content: post.text,
  mediaItems: post.media.map(({ type, url }) => ({ type, url })),
  platforms: post.targets.map(({ network, link }) => ({ platform: NETWORKS[network].zernio, accountId: link, ...(platformOptions[network] ? { platformOptions: platformOptions[network](post.options || {}) } : {}) })),
  scheduledFor: new Date(post.at).toISOString(),
  ...(post.timezone ? { timezone: post.timezone } : {}),
});

// A Zernio post in this plugin's words.
const read = (item) => ({
  providerId: item.id, ownId: item.externalId || null, status: STATUS[item.status] || "scheduled",
  text: item.content || "", at: item.scheduledFor || item.platforms?.find(({ publishedAt }) => publishedAt)?.publishedAt || null,
  media: (item.mediaItems || []).filter(({ url }) => url).map(({ type, url }) => ({ type, url })),
  results: (item.platforms || []).map((result) => ({
    link: result.accountId, network: networkOfZernio(result.platform), status: result.status, url: /^https:\/\//.test(result.platformPostUrl || "") ? result.platformPostUrl : null,
    error: result.error ? clean(typeof result.error === "string" ? result.error : result.error.message) : null,
  })).filter(({ network }) => network),
});

export function zernioPublisher(ctx, key) {
  const client = zernio(ctx, key);
  return {
    // Reasons Zernio would refuse the post. An unclear answer is no reason: scheduling checks the post again.
    async check(post) {
      const reply = await client.send("POST", "/posts/validations", bodyOf(post));
      if (unclear(reply.status) || reply.status === 429) return [];
      if (reply.status !== 200) throw refusal(reply);
      return (reply.body.issues || []).filter(({ severity }) => severity === "error").map(({ platform, message }) => ({ network: networkOfZernio(platform), message: clean(message) }));
    },
    async schedule(post, attempt) {
      const reply = await client.send("POST", "/posts", { ...bodyOf(post), externalId: post.id }, { "idempotency-key": attempt });
      if (reply.status !== 201 && reply.status !== 202) throw refusal(reply);
      return read(reply.body);
    },
    async change(post) {
      const reply = await client.send("PATCH", `/posts/${encodeURIComponent(post.providerId)}`, { ...bodyOf(post), isDraft: false });
      if (reply.status !== 200 && reply.status !== 202) throw refusal(reply);
      return read(reply.body);
    },
    // Resolves once the post is gone, also when it was gone already.
    async cancel(providerId) {
      const reply = await client.send("DELETE", `/posts/${encodeURIComponent(providerId)}`);
      if (![200, 202, 204, 404].includes(reply.status)) throw refusal(reply);
    },
    // The post this plugin sent under its own id, or null when Zernio never received it.
    async find(ownId) {
      const { data = [] } = await client.get("/posts", { externalId: ownId, limit: 1 });
      return data[0] ? read(data[0]) : null;
    },
    async one(providerId) {
      const reply = await client.send("GET", `/posts/${encodeURIComponent(providerId)}`);
      if (reply.status === 404) return null;
      if (reply.status !== 200) throw refusal(reply);
      return read(reply.body);
    },
    // One request per account: Zernio documents a single account per request. A post sent to two accounts is kept once.
    async list(links, from, to) {
      const found = new Map();
      for (let index = 0; index < links.length; index += PARALLEL) {
        const pages = await Promise.all(links.slice(index, index + PARALLEL).map((accountId) => client.all("/posts", { accountId, fromDate: from, toDate: to })));
        for (const item of pages.flat()) found.set(item.id, read(item));
      }
      return [...found.values()];
    },
  };
}
