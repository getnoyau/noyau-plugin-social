// Publishing on Instagram: Meta prepares a post in a "container", then publishes it in one request. Nothing is visible before that request, so everything ahead of it can run again.
// developers.facebook.com/documentation/instagram-platform/content-publishing and .../content-publishing/resumable-uploads
const UPLOADS = "https://rupload.facebook.com";
const TEXT_MAX = 2200;
const HASHTAGS_MAX = 30;
const MENTIONS_MAX = 20;
const FILES_MAX = 20;
// A container ends after 24 hours.
const CONTAINER_MS = 23 * 3_600_000;
// Meta asks to read its state once a minute, for five minutes at most.
const POLL_MS = 60_000;
const TRIES_MAX = 2;

const problem = (message, code = "refused", more = {}) => Object.assign(new Error(message), { code, statusCode: code === "busy" ? 429 : code === "unsure" ? 502 : 422, ...more });

const LIMIT = 2207042;
const NOT_READY = [2207027, 2207008];
// Meta's numbers for what will not change by trying again. .../reference/error-codes
const REASONS = {
  2207004: "This photo is too large for Instagram: 8 MB at most.",
  2207005: "Instagram only takes JPEG photos.",
  2207009: "Instagram does not take the shape of this photo: from 4:5 (portrait) to 1.91:1 (landscape).",
  2207010: "The text is too long for Instagram: 2,200 characters, 30 hashtags and 20 mentions at most.",
  2207026: "Instagram does not take the format of this video. It needs an MP4 or MOV file.",
  2207028: "Instagram does not take this number of files in one post.",
  2207040: "The text mentions too many accounts: 20 at most.",
  2207050: "Instagram restricts this account. Open the Instagram app and follow what it asks.",
  2207051: "Instagram blocked this post to protect its community. Look at the account in the Instagram app.",
};
const UNREACHABLE = "Instagram could not read a file of this post at its address. Check that the link is public, then schedule the post again.";
const ACCESS = "This Instagram key cannot publish: it lacks instagram_content_publish (instagram_business_content_publish with Instagram Login). Create a key with that right and replace this one in Connections.";
const REFUSED = "Instagram refused this post. Check its text and files.";
const UNPREPARED = "Instagram could not prepare the files of this post. Check that it can publish them, then schedule the post again.";

// Without an answer, or with a failure of Meta itself, nobody knows what was done.
const isClear = ({ status, detail }) => status >= 400 && status < 500 && Boolean(detail) && !(detail.code < 3);
const about = (subcode) => REASONS[subcode] || ([2207003, 2207052].includes(subcode) ? UNREACHABLE : null);

// What a refused request means before anything is published: said to the user, or tried again.
function beforehand(failure) {
  if (!failure.statusCode || failure.own) return failure;
  if (failure.code === "key") return failure;
  if (failure.code === "access") return problem(ACCESS, "access");
  const reason = about(failure.detail?.subcode);
  if (reason) return problem(reason);
  return failure.code === "busy" || !isClear(failure) ? problem("Instagram did not answer.", "busy") : problem(REFUSED);
}
const say = (message, code, more) => problem(message, code, { ...more, own: true });

const isLocal = ({ url }) => !url;
const extensionOf = ({ url, file }) => { try { return (file || new URL(url).pathname).split(".").at(-1).toLowerCase(); } catch { return ""; } };
const count = (text, sign) => (text.match(new RegExp(`(?<![\\p{L}\\p{N}_])${sign}[\\p{L}\\p{N}_]`, "gu")) || []).length;

function issueOf({ text, media }, sendsFiles) {
  if ([...text].length > TEXT_MAX) return "The text is longer than 2,200 characters.";
  if (count(text, "#") > HASHTAGS_MAX) return `Instagram takes ${HASHTAGS_MAX} hashtags at most.`;
  if (count(text, "@") > MENTIONS_MAX) return `Instagram takes ${MENTIONS_MAX} mentions at most.`;
  if (!media.length) return "Instagram needs a photo or a video.";
  if (media.length > FILES_MAX) return `A post holds ${FILES_MAX} photos and videos at most.`;
  if (media.some(({ type }) => !["image", "video"].includes(type))) return "Instagram takes photos and videos only, not GIFs or documents.";
  if (media.some((item) => item.type === "image" && isLocal(item))) return "Instagram only takes a photo from a public address. Add it by link, or connect a service that stores files.";
  if (media.some((item) => item.type === "image" && ["png", "webp", "gif", "heic"].includes(extensionOf(item)))) return "Instagram only takes JPEG photos.";
  if (media.some((item) => item.type === "video" && ["webm", "avi"].includes(extensionOf(item)))) return "Instagram only takes MP4 and MOV videos.";
  if (!sendsFiles && media.some(isLocal)) return "With a key of Instagram Login, Instagram only takes a video from a public address. Add it by link, or use a key of Unified Login.";
  // The address LinkedIn gives to a file is not one Instagram can read.
  if (media.some(({ url }) => url && new URL(url).hostname === "api.linkedin.com")) return "This file was sent to LinkedIn, and Instagram cannot read it there. Remove it, then add it by link or from the project's files.";
  return null;
}

// `sendsFiles`: the key can send a video itself. Only one of Unified Login can.
export function publisher(ctx, { get, post, limitOf, token, version, sendsFiles }) {
  const pathOf = (id) => `${version}/${encodeURIComponent(id)}`;
  const stateOf = async (id) => { const { status_code: code, status } = await get(pathOf(id), { fields: "status_code,status" }); return { code, subcode: Number(/\b22\d{5}\b/.exec(String(status || ""))?.[0]) || null }; };
  const create = async (account, params) => {
    const { id } = await post(`${pathOf(account)}/media`, params);
    if (!/^\d+$/.test(String(id || ""))) throw say("Instagram did not answer.", "busy");
    return String(id);
  };

  // A copy of the shared file, as it is now, streamed by Noyau.
  async function sendFile(container, project, name) {
    let file;
    try { file = await ctx.files.fromProject({ projectId: project, name }); } catch (error) {
      if (error.code === "not-found") throw say("The video of this post is no longer in the project's files.");
      if (error.code === "too-large") throw say("The video of this post is too large: 100 MB at most.");
      throw say("Noyau could not read the video of this post.", "busy", { explained: true });
    }
    try {
      if (!["video/mp4", "video/quicktime"].includes(file.type)) throw say(REASONS[2207026]);
      const response = await ctx.fetch(`${UPLOADS}/ig-api-upload${version}/${container}`, { method: "POST", headers: { authorization: `OAuth ${token}`, offset: "0", file_size: String(file.size) }, file: file.id })
        .catch(() => { throw say("The video could not be sent to Instagram.", "busy", { explained: true }); });
      const reply = await response.json().catch(() => null);
      if (response.ok && reply?.success === true) return;
      if (response.status === 401) throw say("Instagram refused the key when it received the video. Create a new one and replace it in Connections.", "key");
      throw response.status >= 500 || response.status === 429 || reply?.debug_info?.retriable !== false ? say("Instagram did not take the video.", "busy", { explained: true }) : say("Instagram refused this video. It needs an MP4 or MOV file of 3 seconds to 15 minutes.");
    } finally { await ctx.files.delete(file.id).catch(() => {}); }
  }

  // One photo or video. `more`: the text, or that it is a part of a carousel.
  async function contain(account, project, item, kind, more) {
    if (item.type === "image") return create(account, { image_url: item.url, ...more });
    if (item.url) return create(account, { media_type: kind, video_url: item.url, ...more });
    const id = await create(account, { media_type: kind, upload_type: "resumable", ...more });
    await sendFile(id, project, item.file);
    return id;
  }

  // Goes on from `before` until Meta has everything: { at, tries, parts, id }.
  async function advance(account, planned, before, { save, until, now }) {
    const { text, media, project } = planned;
    let state = before && now - before.at < CONTAINER_MS ? before : { at: now, tries: 0, parts: [], id: null };
    const keep = async (change) => { state = { ...state, ...change }; await save(state); };
    // Meta's own failures pass, so a container that failed is made once more.
    const again = async (subcode) => {
      const reason = about(subcode);
      if ((reason && reason !== UNREACHABLE) || state.tries + 1 >= TRIES_MAX) throw say(reason || UNPREPARED);
      await keep({ at: now, tries: state.tries + 1, parts: [], id: null });
    };
    // "ready", "wait", or "again" once the container has been dropped.
    const read = async (id) => {
      const { code, subcode } = await stateOf(id);
      if (code === "FINISHED") return "ready";
      if (code === "PUBLISHED") throw say("This post may already be on Instagram. Look at the account before you send it again.", "unsure");
      if (code === "EXPIRED" || code === "ERROR") { await again(subcode); return "again"; }
      return "wait";
    };
    async function step() {
      const caption = text ? { caption: text } : {};
      if (state.id) return read(state.id);
      if (media.length === 1) { await keep({ id: await contain(account, project, media[0], "REELS", caption) }); return read(state.id); }
      while (state.parts.length < media.length) await keep({ parts: [...state.parts, await contain(account, project, media[state.parts.length], "VIDEO", { is_carousel_item: "true" })] });
      for (const part of state.parts) { const said = await read(part); if (said !== "ready") return said; }
      await keep({ id: await create(account, { media_type: "CAROUSEL", children: state.parts.join(","), ...caption }) });
      return read(state.id);
    }
    for (;;) {
      const said = await step();
      if (said === "ready") return true;
      if (said === "again") continue;
      if (Date.now() + POLL_MS > until) return false;
      await new Promise((resolve) => { setTimeout(resolve, POLL_MS); });
    }
  }

  return {
    check: async (planned) => { const message = issueOf(planned, sendsFiles); return message ? [{ network: "instagram", message }] : []; },
    takesFile: ({ type }) => sendsFiles && type === "video",
    prepare: (account, planned, before, tools) => advance(account, planned, before, tools).catch((failure) => { throw beforehand(failure); }),

    async send(account, { prepared }) {
      const { id: container } = prepared[account];
      // Read, never assumed: Meta gives this number and changes it. Without an answer, Meta counts by itself in the next request.
      const [quota] = (await limitOf(account).catch(() => ({}))).data || [];
      const total = quota?.config?.quota_total;
      if (total > 0 && quota.quota_usage >= total) throw problem(`Instagram's limit is reached: ${quota.quota_usage} of ${total} posts in 24 hours.`, "busy", { explained: true });
      let reply;
      try { reply = await post(`${pathOf(account)}/media_publish`, { creation_id: container }); } catch (failure) {
        if (!failure.statusCode) throw failure;
        const subcode = failure.detail?.subcode;
        if (subcode === LIMIT) throw problem("Instagram's limit of posts in 24 hours is reached.", "busy", { explained: true });
        if (NOT_READY.includes(subcode)) throw problem("Instagram is still preparing this post.", "busy", { explained: true });
        if (isClear(failure)) throw beforehand(failure);
      }
      if (!/^\d+$/.test(String(reply?.id || ""))) {
        // Never sent a second time: the container says whether the first one arrived.
        if ((await stateOf(container).catch(() => null))?.code === "PUBLISHED") return { url: null };
        throw problem("Instagram did not confirm this post.", "unsure");
      }
      const { permalink } = await get(pathOf(reply.id), { fields: "permalink" }).catch(() => ({}));
      const note = { CAPTION_NOT_ATTACHED: "Instagram published it without its text. Add the text in the Instagram app.", USER_TAGGING_FAILURE: "Instagram could not tag the accounts." }[reply.config_issue];
      return { url: /^https:\/\/www\.instagram\.com\//.test(permalink || "") ? permalink : null, note };
    },
  };
}
