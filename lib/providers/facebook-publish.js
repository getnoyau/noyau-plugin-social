// Publishing on a Facebook Page. Facebook plans the posts itself, so Social gives them ahead of their time and they go out when this computer is off.
// developers.facebook.com/documentation/pages-api/posts, .../video-api/guides/reels-publishing, .../docs/graph-api/reference/page/photos
import { isClear } from "./meta.js";
import { sendVideo, withProjectFile } from "./meta-upload.js";

const TEXT_MAX = 63_206;
const PHOTOS_MAX = 10;
const PHOTO_MAX_BYTES = 4_000_000;
const DAY = 86_400_000;
// Facebook wants 10 minutes at least, and takes 30 days for a post and 29 for a reel.
const SOON_MS = 11 * 60_000;
export const AHEAD_DAYS = 29;
const LISTED = 100;
const CLOCKS_MS = 2 * 60_000;
// How long a reel whose last answer was lost may stay unplanned before it is taken for a request that never arrived.
const UNPLANNED_MS = 30 * 60_000;

const problem = (message, code = "refused", more = {}) => Object.assign(new Error(message), { code, statusCode: { busy: 429, unsure: 502, down: 502, published: 409 }[code] || 422, own: true, ...more });
const ACCESS = "This Facebook key cannot publish on this Page: it lacks pages_manage_posts, or its owner may not create content there. Create a key with that right and replace this one in Connections.";
const REEL = "a vertical MP4 or MOV file (9:16) of 3 to 90 seconds, 540 × 960 at least";
const DUPLICATE = 506;

function beforehand(failure) {
  if (!failure.statusCode || failure.own || failure.code === "key") return failure;
  if (failure.code === "access") return problem(ACCESS, "access");
  if (failure.detail?.code === DUPLICATE) return problem("Facebook refused this post: the same one was already published.");
  return failure.code === "busy" || !isClear(failure) ? problem("Facebook did not answer.", "busy") : problem("Facebook refused this post. Check its text and files.");
}
const isGone = ({ code, detail }) => code === "gone" || detail?.subcode === 33;

const isReel = ({ media }) => media[0]?.type === "video";
const extensionOf = ({ url, file }) => { try { return (file || new URL(url).pathname).split(".").at(-1).toLowerCase(); } catch { return ""; } };
const linkIn = (text) => /https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]}'’»]/.exec(text)?.[0] || null;
const secondsOf = (time) => Math.floor(Date.parse(time) / 1000);

function issueOf({ text, media }) {
  const videos = media.filter(({ type }) => type === "video");
  if ([...text].length > TEXT_MAX) return "The text is longer than 63,206 characters.";
  if (media.some(({ type }) => !["image", "video"].includes(type))) return "Facebook takes photos and videos from here, not GIFs or documents.";
  if (videos.length && media.length > 1) return "A post holds one video, or photos.";
  if (media.length > PHOTOS_MAX) return `A post holds ${PHOTOS_MAX} photos at most.`;
  if (media.some((item) => item.type === "image" && ["webp", "heic"].includes(extensionOf(item)))) return "Facebook takes JPEG and PNG photos.";
  if (media.some((item) => item.type === "image" && item.size > PHOTO_MAX_BYTES)) return "This photo is too large for Facebook: 4 MB at most.";
  if (videos.some((item) => ["webm", "avi"].includes(extensionOf(item)))) return "Facebook takes MP4 and MOV videos.";
  if (media.some(({ url }) => url && new URL(url).hostname === "api.linkedin.com")) return "This file was sent to LinkedIn, and Facebook cannot read it there. Remove it, then add it by link or from the project's files.";
  return null;
}

// `pageOf(id)` → { get, post, remove, token, base } of a Page, with its own token.
export function publisher(ctx, { version, pageOf }) {
  // The photos wait on Facebook, unpublished, until the post names them.
  async function sendPhoto(page, link, project, item, isPlanned) {
    const fields = { published: "false", ...(isPlanned ? { temporary: "true" } : {}) };
    let reply;
    if (item.url) reply = await page.post(`/${link}/photos`, { url: item.url, ...fields });
    else {
      reply = await withProjectFile(ctx, { project, file: item.file, what: "photo" }, async ({ id, size }) => {
        if (size > PHOTO_MAX_BYTES) throw problem("This photo is too large for Facebook: 4 MB at most.");
        return page.post(`/${link}/photos`, null, { file: id, form: { name: "source", fields } });
      });
    }
    if (!/^\d+$/.test(String(reply.id || ""))) throw problem("Facebook did not answer.", "busy");
    return String(reply.id);
  }

  // One request that makes the post. `when`: null to publish now.
  async function writePost(page, link, { text, media, project }, when, about) {
    const photos = [];
    for (const item of media) photos.push(await sendPhoto(page, link, project, item, Boolean(when)));
    const shared = !photos.length && linkIn(text);
    await about?.();
    const { id } = await page.post(`/${link}/feed`, {
      ...(text ? { message: text } : {}), ...(shared ? { link: shared } : {}),
      ...Object.fromEntries(photos.map((photo, index) => [`attached_media[${index}]`, JSON.stringify({ media_fbid: photo })])),
      ...(when ? { published: "false", scheduled_publish_time: String(when), ...(photos.length ? { unpublished_content_type: "SCHEDULED" } : {}) } : {}),
    });
    if (!/^\d+_\d+$/.test(String(id || ""))) throw problem("Facebook did not confirm this post.", "unsure");
    return { id: String(id), kind: "post", isChecked: true };
  }

  // A reel is sent whole, then a last request plans or publishes it. The number of the video tells afterwards what happened.
  async function writeReel(page, link, { text, media: [item], project }, when, about) {
    const { video_id: id } = await page.post(`/${link}/video_reels`, { upload_phase: "start" });
    if (!/^\d+$/.test(String(id || ""))) throw problem("Facebook did not answer.", "busy");
    await sendVideo(ctx, { name: "Facebook", token: page.token, place: `/video-upload${version}/${id}`, project, file: item.file, url: item.url, limits: REEL });
    await about?.({ video: String(id) });
    const reply = await page.post(`/${link}/video_reels`, { upload_phase: "finish", video_id: String(id), ...(text ? { description: text } : {}), ...(when ? { video_state: "SCHEDULED", scheduled_publish_time: String(when) } : { video_state: "PUBLISHED" }) });
    if (reply.success !== true) throw problem("Facebook did not confirm this post.", "unsure");
    return { id: String(id), kind: "reel" };
  }
  const write = (page, link, post, when, about) => (isReel(post) ? writeReel : writePost)(page, link, post, when, about);

  // { state, url, message, isChecked }: what Facebook says of a post it holds.
  async function look(link, { id, kind }) {
    const page = await pageOf(link);
    if (kind === "post") {
      const { is_published: isOut } = await page.get(`/${id}`, { fields: "is_published" });
      return { state: isOut ? "published" : "waiting", url: `https://www.facebook.com/${id}`, isChecked: true };
    }
    const { status = {} } = await page.get(`/${id}`, { fields: "status" });
    const { video_status: video, processing_phase: processing, publishing_phase: publishing } = status;
    if (publishing?.publish_status === "published") return { state: "published", url: `https://www.facebook.com/reel/${id}`, isChecked: true };
    if ([video, processing?.status, publishing?.status, publishing?.publish_status].includes("error") || ["expired", "upload_failed"].includes(video)) return { state: "failed", message: `Facebook could not use this video. It needs ${REEL}.` };
    return { state: "waiting", isPlanned: publishing?.publish_status === "scheduled", isWorking: [processing?.status, publishing?.status].includes("in_progress"), isChecked: processing?.status === "completed" || processing?.status === "complete" };
  }
  const seen = async (link, held) => {
    try { return await look(link, held); } catch (failure) {
      if (isGone(failure)) return { state: "gone" };
      throw beforehand(failure);
    }
  };

  // A post asked for without a clear answer. It is known by its text and its time, a reel by its video. null: Facebook does not have it.
  // `unconfirmed`: Facebook has the video, and does not say yet whether it will publish it.
  async function find(link, { text, at }, asked) {
    if (asked.video) {
      const { state, isPlanned, isWorking } = await seen(link, { id: asked.video, kind: "reel" });
      if (state === "gone") return null;
      return { id: asked.video, kind: "reel", ...(state === "waiting" && !isPlanned ? { unconfirmed: asked.at, isWorking } : {}) };
    }
    const page = await pageOf(link);
    const same = (item) => String(item.message || "").trim() === text.trim() && /^\d+_\d+$/.test(item.id || "");
    try {
      const { data: planned = [], paging } = await page.get(`/${link}/scheduled_posts`, { fields: "id,message,scheduled_publish_time", limit: LISTED });
      const { data: out = [] } = await page.get(`/${link}/published_posts`, { fields: "id,message,created_time", limit: LISTED });
      const found = planned.find((item) => same(item) && Number(item.scheduled_publish_time) === secondsOf(at)) || out.find((item) => same(item) && Date.parse(item.created_time) >= asked.at - CLOCKS_MS);
      if (!found && paging?.next) throw problem("Facebook has too many planned posts to find this one.", "busy", { explained: true });
      return found ? { id: found.id, kind: "post", isChecked: true } : null;
    } catch (failure) { throw beforehand(failure); }
  }

  // Facebook still prepares a reel after it has accepted it.
  const resultOf = (made) => (made.kind === "reel" ? { held: made } : { url: `https://www.facebook.com/${made.id}` });

  return {
    check: async (post) => { const message = issueOf(post); return message ? [{ network: "facebook", message }] : []; },
    takesFile: () => true,

    // Publishes now, for a post Facebook does not hold: its time was too close, or Facebook refused it in advance.
    async send(link, post) {
      const page = await pageOf(link);
      let asked = null;
      try {
        const made = await write(page, link, post, null, (more = {}) => { asked = { at: Date.now(), ...more }; });
        return resultOf(made);
      } catch (failure) {
        // Nothing was asked to be published yet, or Facebook said no: this can be tried again, or told.
        if (!failure.statusCode || !asked || (failure.code !== "unsure" && isClear(failure))) throw beforehand(failure);
        const found = await find(link, post, asked).catch(() => (asked.video ? { id: asked.video, kind: "reel", unconfirmed: asked.at } : null));
        if (found) return resultOf(found);
        throw problem("Facebook did not confirm this post.", "unsure");
      }
    },

    there: {
      takes: ({ at }, now) => Date.parse(at) - now >= SOON_MS && Date.parse(at) - now <= AHEAD_DAYS * DAY - SOON_MS,
      find,
      look: seen,
      async place(link, post, asked, save) {
        const found = asked && await find(link, post, asked);
        if (found && !found.unconfirmed) return found;
        if (found) {
          // Never a second video while Facebook has the first. One it never planned is deleted, and the next run sends another once it is gone.
          if (!found.isWorking && Date.now() - asked.at > UNPLANNED_MS) await this.remove(link, found);
          throw problem("Facebook has not planned this video yet.", "busy");
        }
        let isAsked = false;
        try { return await write(await pageOf(link), link, post, secondsOf(post.at), (more = {}) => { isAsked = true; return save({ at: Date.now(), ...more }); }); } catch (failure) {
          // Facebook said no to the last request: nothing is left to look for.
          if (isAsked && failure.code !== "unsure" && isClear(failure)) await save(null);
          throw beforehand(failure);
        }
      },
      async remove(link, held) {
        const unchanged = () => problem("Facebook did not answer. This post is unchanged there: try again in a minute.", "down");
        let state;
        try { ({ state } = await seen(link, held)); } catch (failure) { throw failure.code === "busy" ? unchanged() : failure; }
        if (state === "gone") return;
        if (state === "published") throw problem("This post is already published on Facebook.", "published");
        const page = await pageOf(link);
        try {
          if ((await page.remove(`/${held.id}`)).success !== true) throw unchanged();
        } catch (failure) {
          if (isGone(failure)) return;
          const said = beforehand(failure);
          throw ["access", "key"].includes(said.code) || !said.statusCode ? said : unchanged();
        }
      },
    },
  };
}
