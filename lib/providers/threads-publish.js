// Publishing on Threads: Meta prepares a post in a "container", then publishes it in one request. Nothing is visible before that request, so everything ahead of it can run again.
// developers.facebook.com/documentation/threads/posts and .../threads/troubleshooting
import { isClear } from "./meta.js";

const TEXT_MAX = 500;
const LINKS_MAX = 5;
const FILES_MAX = 20;
// A container ends after 24 hours.
const CONTAINER_MS = 23 * 3_600_000;
// Meta asks to read its state once a minute, for five minutes at most.
const POLL_MS = 60_000;
const TRIES_MAX = 2;

const problem = (message, code = "refused", more = {}) => Object.assign(new Error(message), { code, statusCode: code === "busy" ? 429 : code === "unsure" ? 502 : 422, own: true, ...more });

// What Meta says of a file it could not use. .../threads/troubleshooting
const REASONS = {
  FAILED_PROCESSING_AUDIO: "Threads could not read the sound of this video. It needs AAC audio.",
  FAILED_PROCESSING_VIDEO: "Threads could not read this video. It needs an MP4 or MOV file.",
  INVALID_ASPEC_RATIO: "Threads does not take the shape of this photo or video.",
  INVALID_BIT_RATE: "The bit rate of this video is too high for Threads: 100 Mbps at most.",
  INVALID_DURATION: "Threads takes videos of 5 minutes at most.",
  INVALID_FRAME_RATE: "Threads takes videos of 23 to 60 images a second.",
  INVALID_AUDIO_CHANNELS: "Threads only takes mono or stereo sound.",
  INVALID_AUDIO_CHANNEL_LAYOUT: "Threads only takes mono or stereo sound.",
};
const ACCESS = "This Threads key cannot publish: it lacks threads_content_publish, or the account is not a tester of your Meta app. Create a key with that right and replace this one in Connections.";
const REFUSED = "Threads refused this post. Check its text and files.";
const UNPREPARED = "Threads could not prepare this post. Check that the links of its files are public, then schedule it again.";

// What a refused request means before anything is published: said to the user, or tried again.
function beforehand(failure) {
  if (!failure.statusCode || failure.own || failure.code === "key") return failure;
  if (failure.code === "access") return problem(ACCESS, "access");
  return failure.code === "busy" || !isClear(failure) ? problem("Threads did not answer.", "busy") : problem(REFUSED);
}

const extensionOf = (url) => { try { return new URL(url).pathname.split(".").at(-1).toLowerCase(); } catch { return ""; } };
// Threads counts an emoji as its bytes, and any other character as one.
const lengthOf = (text) => [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(text)].reduce((sum, { segment }) => sum + (/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(segment) ? Buffer.byteLength(segment) : [...segment].length), 0);

function issueOf({ text, media }) {
  if (lengthOf(text) > TEXT_MAX) return "The text is too long for Threads: 500 characters at most, and an emoji counts for several.";
  if ((text.match(/https?:\/\//gi) || []).length > LINKS_MAX) return `Threads takes ${LINKS_MAX} links at most.`;
  if (!media.length) return text.trim() ? null : "Threads needs a text, a photo or a video.";
  if (media.length > FILES_MAX) return `A post holds ${FILES_MAX} photos and videos at most.`;
  if (media.some(({ type }) => !["image", "video"].includes(type))) return "Threads takes photos and videos only, not GIFs or documents.";
  if (media.some(({ url }) => !url)) return "Threads only takes a file from a public address. Add it by link, or connect a service that stores files.";
  if (media.some(({ type, url }) => type === "image" && ["webp", "gif", "heic"].includes(extensionOf(url)))) return "Threads only takes JPEG and PNG photos.";
  if (media.some(({ type, url }) => type === "video" && ["webm", "avi"].includes(extensionOf(url)))) return "Threads only takes MP4 and MOV videos.";
  // The address LinkedIn gives to a file is not one Meta can read.
  if (media.some(({ url }) => new URL(url).hostname === "api.linkedin.com")) return "This file was sent to LinkedIn, and Threads cannot read it there. Remove it, then add it by link.";
  return null;
}

export function publisher({ get, post, version }) {
  const pathOf = (id) => `${version}/${encodeURIComponent(id)}`;
  const stateOf = (id) => get(pathOf(id), { fields: "status,error_message" });
  const create = async (account, params) => {
    const { id } = await post(`${pathOf(account)}/threads`, params);
    if (!/^\d+$/.test(String(id || ""))) throw problem("Threads did not answer.", "busy");
    return String(id);
  };
  const contain = (account, { type, url }, more) => create(account, type === "video" ? { media_type: "VIDEO", video_url: url, ...more } : { media_type: "IMAGE", image_url: url, ...more });

  // Goes on from `before` until Meta has everything: { at, tries, parts, id }.
  async function advance(account, { text, media }, before, { save, until, now }) {
    let state = before && now - before.at < CONTAINER_MS ? before : { at: now, tries: 0, parts: [], id: null };
    const keep = async (change) => { state = { ...state, ...change }; await save(state); };
    // "ready", "wait", or "again" once a container that failed has been dropped: Meta's own failures pass, so it is made once more.
    const read = async (id) => {
      const { status, error_message: reason } = await stateOf(id);
      if (status === "FINISHED") return "ready";
      if (status === "PUBLISHED") throw problem("This post may already be on Threads. Look at the account before you send it again.", "unsure");
      if (status !== "EXPIRED" && status !== "ERROR") return "wait";
      if (REASONS[reason] || state.tries + 1 >= TRIES_MAX) throw problem(REASONS[reason] || UNPREPARED);
      await keep({ at: now, tries: state.tries + 1, parts: [], id: null });
      return "again";
    };
    async function step() {
      const words = text ? { text } : {};
      if (state.id) return read(state.id);
      if (media.length < 2) { await keep({ id: await (media.length ? contain(account, media[0], words) : create(account, { media_type: "TEXT", ...words })) }); return read(state.id); }
      while (state.parts.length < media.length) await keep({ parts: [...state.parts, await contain(account, media[state.parts.length], { is_carousel_item: "true" })] });
      for (const part of state.parts) { const said = await read(part); if (said !== "ready") return said; }
      await keep({ id: await create(account, { media_type: "CAROUSEL", children: state.parts.join(","), ...words }) });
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
    check: async (planned) => { const message = issueOf(planned); return message ? [{ network: "threads", message }] : []; },
    prepare: (account, planned, before, tools) => advance(account, planned, before, tools).catch((failure) => { throw beforehand(failure); }),

    async send(account, { prepared }) {
      const { id: container } = prepared[account];
      // Read, never assumed. Without an answer, Meta counts by itself in the next request.
      const [quota] = (await get(`${pathOf(account)}/threads_publishing_limit`, { fields: "quota_usage,config" }).catch(() => ({}))).data || [];
      const total = quota?.config?.quota_total;
      if (total > 0 && quota.quota_usage >= total) throw problem(`The limit of Threads is reached: ${quota.quota_usage} of ${total} posts in 24 hours.`, "busy", { explained: true });
      let reply;
      try { reply = await post(`${pathOf(account)}/threads_publish`, { creation_id: container }); } catch (failure) {
        if (!failure.statusCode) throw failure;
        if (isClear(failure)) throw beforehand(failure);
      }
      if (!/^\d+$/.test(String(reply?.id || ""))) {
        // Never sent a second time: the container says whether the first one arrived.
        if ((await stateOf(container).catch(() => null))?.status === "PUBLISHED") return { url: null };
        throw problem("Threads did not confirm this post.", "unsure");
      }
      const { permalink } = await get(pathOf(reply.id), { fields: "permalink" }).catch(() => ({}));
      return { url: /^https:\/\/www\.threads\.(?:com|net)\//.test(permalink || "") ? permalink : null };
    },
  };
}
