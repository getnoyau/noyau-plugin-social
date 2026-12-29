// LinkedIn with a member's token: posts on their own profile, and on the company Pages they manage when the token has that right.
// LinkedIn plans nothing and gives no figures without a review of the app, so lib/outbox.js keeps the posts until their time.
// The profile uses the API of "Share on LinkedIn", open to every app. A Page uses the versioned one, given after a review.
import { outbox } from "../outbox.js";
import { reader } from "./read.js";

const API = "https://api.linkedin.com";
// LinkedIn supports each version for about a year.
const VERSION = "202611";
const TEXT_MAX = 3000;
const IMAGES_MAX = 9;
const KEPT_MS = 12 * 3_600_000;
const SOON_MS = 60_000;
const ACCOUNTS = "linkedin.accounts";
const POSTING_ROLES = ["ADMINISTRATOR", "CONTENT_ADMINISTRATOR", "CONTENT_ADMIN"];
const MESSAGES = {
  key: "LinkedIn refused the access token: it ends after about 60 days, or it was revoked. Create a new one and replace the key in Connections.",
  access: "This LinkedIn token cannot do this. It needs the permissions openid, profile and w_member_social, and w_organization_social for a company Page.",
};

const isPage = (urn) => urn.startsWith("urn:li:organization:");
const problem = (message, code, statusCode = 422) => Object.assign(new Error(message), { code, statusCode });
// In the text of a Page's post these characters are commands. A hashtag stays one.
const escaped = (text) => text.replace(/[\\|{}@[\]()<>*_~]/g, "\\$&").replace(/#(?![\p{L}\p{N}])/gu, "\\#");

function refusal({ status, text }) {
  if (status === 0 || status === 408 || status >= 500) return problem("LinkedIn did not confirm the request.", "unsure", 502);
  if (status === 401) return problem(MESSAGES.key, "key");
  if (status === 403) return problem(MESSAGES.access, "access");
  if (status === 426) return problem("LinkedIn no longer accepts this version of Social for company Pages. Update Social.", "refused");
  if (status === 429) return problem("LinkedIn is limiting requests. Try again tomorrow.", "busy", 429);
  if (/duplicate/i.test(text)) return problem("LinkedIn refused this post: the same one was already published.", "duplicate", 409);
  return problem("LinkedIn refused this post. Check its text and files.", "refused");
}

// A file already sent to LinkedIn, as an address: what it is there, and the only account that can use it.
const addressOf = (urn, owner) => `${API}/${isPage(owner) ? `rest/images/${urn}` : `v2/assets/${urn.split(":").at(-1)}`}#${owner}`;
function fileOf(address) {
  const [, kind, id, owner] = /\/(v2\/assets|rest\/images)\/([\w:-]+)#(urn:li:(?:person|organization):[\w-]+)$/.exec(address || "") || [];
  return address?.startsWith(`${API}/`) && owner ? { urn: kind === "v2/assets" ? `urn:li:digitalmediaAsset:${id}` : id, owner } : null;
}

function profileBody(author, { text, media }) {
  const category = !media.length ? "NONE" : media[0].type === "video" ? "VIDEO" : "IMAGE";
  return {
    author, lifecycleState: "PUBLISHED",
    specificContent: { "com.linkedin.ugc.ShareContent": { shareCommentary: { text }, shareMediaCategory: category, ...(media.length ? { media: media.map(({ url }) => ({ status: "READY", media: fileOf(url).urn })) } : {}) } },
    visibility: { "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC" },
  };
}
function pageBody(author, { text, media }) {
  const images = media.map(({ url }) => ({ id: fileOf(url).urn }));
  return {
    author, commentary: escaped(text), visibility: "PUBLIC", distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    ...(images.length ? { content: images.length > 1 ? { multiImage: { images } } : { media: images[0] } } : {}),
    lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false,
  };
}

function issuesOf({ text, media, targets }) {
  const say = (message) => [{ network: "linkedin", message }];
  const videos = media.filter(({ type }) => type === "video").length;
  if ([...text].length > TEXT_MAX) return say(`The text is longer than ${TEXT_MAX.toLocaleString("en")} characters.`);
  if (media.some(({ type }) => type === "document")) return say("Documents cannot be sent from here yet. Publish this one on LinkedIn.");
  if (videos && media.length > 1) return say("A post holds one video, or images.");
  if (media.length > IMAGES_MAX) return say(`A post holds ${IMAGES_MAX} images at most.`);
  if (videos && targets.some(({ link }) => isPage(link))) return say("A video cannot be sent to a company Page from here yet.");
  if (media.some(({ url }) => !fileOf(url))) return say("LinkedIn needs the file itself. Remove it, then add it from this device or from the project's files.");
  if (media.some(({ url }) => targets.some(({ link }) => link !== fileOf(url).owner))) return say(targets.length > 1 ? "Files belong to one LinkedIn account. Make one post for each account." : "These files were sent for another LinkedIn account. Add them again.");
  return [];
}

export default {
  id: "linkedin",
  name: "LinkedIn",
  site: "https://www.linkedin.com/developers/apps",
  description: "Publishes the posts you schedule on your own profile, and on your company Page if LinkedIn gave your app that right. LinkedIn gives no figures without a review of the app.",
  networks: ["linkedin"],
  can: ["publish", "media"],
  holds: true,
  privateFiles: true,
  creates: true,
  credential: { label: "Access token", hint: "From the token generator of your LinkedIn app, with openid, profile and w_member_social. A company Page also needs w_organization_social and r_organization_admin, which LinkedIn gives after a review. A token lasts about 60 days. Noyau seals it and never shows it again." },

  connect(ctx, token) {
    const headers = { authorization: `Bearer ${token}`, "x-restli-protocol-version": "2.0.0" };
    const versioned = { ...headers, "linkedin-version": VERSION };
    const { get } = reader(ctx, { name: "LinkedIn", credential: "access token", base: API, headers, messages: MESSAGES });
    const { get: getPage } = reader(ctx, { name: "LinkedIn", credential: "access token", base: API, headers: versioned });

    async function me() {
      const { sub, name } = await get("/v2/userinfo");
      if (!/^[\w-]+$/.test(sub || "")) throw problem(MESSAGES.access, "access");
      return { id: `urn:li:person:${sub}`, network: "linkedin", handle: "", name: name || "Your profile", group: "Profile", followers: null, lost: false };
    }
    // Most tokens have no right on Pages: that is no error, there is just no Page to offer.
    async function pages() {
      let found;
      try { found = await getPage("/rest/organizationAcls", { q: "roleAssignee", state: "APPROVED", count: 50 }); } catch (failure) { if (["busy", "down"].includes(failure.code)) throw failure; return []; }
      const roles = (found.elements || []).filter(({ role }) => POSTING_ROLES.includes(role)).map((item) => item.organization || item.organizationTarget).filter((urn) => /^urn:li:organization:\d+$/.test(urn || ""));
      return Promise.all([...new Set(roles)].map(async (urn) => {
        const page = await getPage(`/rest/organizations/${urn.split(":").at(-1)}`).catch(() => ({}));
        return { id: urn, network: "linkedin", handle: page.vanityName ? `company/${page.vanityName}` : "", name: page.localizedName || "Company Page", group: "Page", followers: null, lost: false };
      }));
    }
    async function load() {
      const accounts = [await me(), ...await pages()];
      await ctx.storage.set(ACCOUNTS, { at: Date.now(), accounts });
      return accounts;
    }
    // Every page of Social asks for them, and LinkedIn counts requests by the day.
    async function accounts() {
      const saved = await ctx.storage.get(ACCOUNTS);
      const age = saved ? Date.now() - saved.at : Infinity;
      return age < KEPT_MS && !(age > SOON_MS && ((await ctx.storage.get("refreshed"))?.at || 0) > saved.at) ? saved.accounts : load();
    }

    async function post(path, body, more) {
      let response;
      let text = "";
      try {
        response = await ctx.fetch(`${API}${path}`, { method: "POST", headers: { ...more, "content-type": "application/json" }, body: JSON.stringify(body) });
        text = await response.text();
      } catch (error) { throw error.code === "network-denied" ? error : refusal({ status: 0 }); }
      if (!response.ok) throw refusal({ status: response.status, text });
      let reply = null;
      try { reply = JSON.parse(text); } catch { /* the answer of a Page has no body */ }
      return { reply, id: response.headers.get("x-restli-id") || reply?.id || "" };
    }

    async function send(link, planned) {
      const { id } = isPage(link) ? await post("/rest/posts", pageBody(link, planned), versioned) : await post("/v2/ugcPosts", profileBody(link, planned), headers);
      return { url: /^urn:li:(?:share|ugcPost):\d+$/.test(id) ? `https://www.linkedin.com/feed/update/${id}/` : null };
    }

    async function upload(file, { links = [] } = {}) {
      const owner = links[0] || (await accounts())[0].id;
      const isVideo = file.type.startsWith("video/");
      if (isVideo && isPage(owner)) throw problem("A video cannot be sent to a company Page from here yet.", "media");
      let place;
      try {
        if (isPage(owner)) {
          const { value } = (await post("/rest/images?action=initializeUpload", { initializeUploadRequest: { owner } }, versioned)).reply;
          place = { url: value.uploadUrl, urn: value.image };
        } else {
          const { value } = (await post("/v2/assets?action=registerUpload", { registerUploadRequest: { recipes: [`urn:li:digitalmediaRecipe:feedshare-${isVideo ? "video" : "image"}`], owner, serviceRelationships: [{ relationshipType: "OWNER", identifier: "urn:li:userGeneratedContent" }] } }, headers)).reply;
          place = { url: value.uploadMechanism["com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest"].uploadUrl, urn: value.asset };
        }
      } catch (failure) { if (["key", "access", "busy"].includes(failure.code)) throw failure; throw problem("LinkedIn did not take the file. Try again.", "media", 502); }
      let stored;
      try { stored = await ctx.fetch(place.url, { method: "PUT", headers: { authorization: headers.authorization, "content-type": file.type }, file: file.id }); } catch (error) {
        throw problem(error.code === "network-denied" ? "LinkedIn stores this file at an address this plugin does not know. Publish it on LinkedIn instead." : "The file could not be sent to LinkedIn. Try again.", "media", 502);
      }
      if (!stored.ok) throw problem(stored.status === 413 ? "This file is too large for LinkedIn." : "LinkedIn did not take the file. Try again, or choose another one.", "media");
      return addressOf(place.urn, owner);
    }

    // Read now, not from what was kept: this is what says that the token still works.
    const ready = async () => (await load()).map(({ id }) => id);
    return { verify: load, accounts, upload, check: async (planned) => issuesOf(planned), ...outbox(ctx, { id: "linkedin", name: "LinkedIn", ready, send }) };
  },
};
