// Small images of the posts, made by Noyau or by the page, kept in the account's storage. The page only knows their ids.
import { createHash } from "node:crypto";
import { fail } from "./errors.js";

const ID = /^[\w-]{8,64}$/;
const PREVIEW = /^data:image\/(?:webp|jpeg);base64,[A-Za-z0-9+/]+=*$/;
const PREVIEW_MAX = 200_000;
const ASKED_MAX = 12;
// These addresses change their signature at each reading: the path alone names the image.
const SIGNED = [".cdninstagram.com", ".fbcdn.net", ".tiktokcdn.com", ".tiktokcdn-us.com", ".tiktokcdn-eu.com"];
const UNUSED_MS = 86_400_000;

const thumbKey = (id) => `thumb.${id}`;
export const isThumbId = (value) => typeof value === "string" && ID.test(value);

export function thumbId(address) {
  let url;
  try { url = new URL(address); } catch { return null; }
  const name = SIGNED.some((host) => url.hostname.endsWith(host)) ? url.pathname : url.href;
  return `u${createHash("sha256").update(name).digest("hex").slice(0, 32)}`;
}

// The image shown for a file: the preview made when it was picked, or the image itself. A video added by link has none.
export const thumbOf = ({ type, url, thumb } = {}) => thumb || (url && type !== "video" && type !== "document" ? thumbId(url) : null);

export async function savePreview(ctx, id, dataUrl) {
  if (!dataUrl) return null;
  if (!PREVIEW.test(dataUrl) || dataUrl.length > PREVIEW_MAX) throw fail("This preview cannot be used.");
  await ctx.storage.set(thumbKey(id), { dataUrl, at: Date.now() });
  return id;
}

// { id: dataUrl, or null when the image cannot be read }. `sources` gives the address of each id this project knows.
export async function readThumbs(ctx, ids, sources) {
  const wanted = [...new Set(Array.isArray(ids) ? ids.filter(isThumbId) : [])].slice(0, ASKED_MAX);
  const found = await Promise.all(wanted.map(async (id) => {
    const saved = await ctx.storage.get(thumbKey(id));
    if (saved) return [id, saved.dataUrl];
    const url = sources.get(id);
    if (!url) return [id, null];
    try {
      const { dataUrl } = await ctx.media.thumbnail(url, { size: 480, quality: 70, fit: "inside" });
      await ctx.storage.set(thumbKey(id), { dataUrl, at: Date.now() });
      return [id, dataUrl];
    } catch { return [id, null]; }
  }));
  return Object.fromEntries(found);
}

// Deletes the images no post uses any more. A preview made today may belong to a post that is still being written.
export async function pruneThumbs(ctx, used, now = Date.now()) {
  for (const key of (await ctx.storage.list()).filter((name) => name.startsWith("thumb."))) {
    if (used.has(key.slice(6))) continue;
    if (now - ((await ctx.storage.get(key))?.at || 0) > UNUSED_MS) await ctx.storage.delete(key);
  }
}
