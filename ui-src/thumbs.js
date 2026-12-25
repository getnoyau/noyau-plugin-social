// Images of the posts: read by id from the plugin's server, or made here from a file that was just picked.
import { useEffect, useState } from "react";
import { noyau } from "./bridge.js";

const BATCH = 6;
const SIDE = 480;
const READ_MS = 8000;
const cache = new Map();

// { id: dataUrl, null when there is no image }. An id still being read is absent.
export function useThumbs(project, ids) {
  const [, redraw] = useState(0);
  const wanted = [...new Set(ids.filter(Boolean))].join(",");
  useEffect(() => {
    let active = true;
    const missing = wanted.split(",").filter((id) => id && !cache.has(id));
    (async () => {
      for (let index = 0; active && index < missing.length; index += BATCH) {
        const part = missing.slice(index, index + BATCH);
        const thumbs = await noyau.post("/thumbs", { project, ids: part }).then((reply) => reply.thumbs, () => ({}));
        for (const id of part) cache.set(id, thumbs[id] || null);
        if (active) redraw((before) => before + 1);
      }
    })();
    return () => { active = false; };
  }, [project, wanted]);
  return cache;
}
export const keepThumb = (id, dataUrl) => { if (id && dataUrl) cache.set(id, dataUrl); };

const event = (node, good) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("timeout")), READ_MS);
  node.addEventListener(good, () => { clearTimeout(timer); resolve(); }, { once: true });
  node.addEventListener("error", () => { clearTimeout(timer); reject(new Error("unreadable")); }, { once: true });
});

// A small image of a picked photo or video, or null when this browser cannot read it.
export async function previewOf(file) {
  const url = URL.createObjectURL(file);
  const video = file.type.startsWith("video/");
  const node = document.createElement(video ? "video" : "img");
  try {
    if (video) {
      Object.assign(node, { muted: true, playsInline: true, preload: "auto", tabIndex: -1 });
      // WebKit only paints a video that is in the page.
      node.setAttribute("aria-hidden", "true");
      node.className = "video-reader";
      document.body.append(node);
      const ready = event(node, "loadeddata");
      node.src = url;
      await ready;
      // Only its sound can be read here, as for HEVC in most Chromium browsers.
      if (!node.videoWidth) return null;
      // TikTok uses the first second as the cover.
      if (node.duration > 1.2) { const moved = event(node, "seeked"); node.currentTime = 1; await moved; }
    } else { const ready = event(node, "load"); node.src = url; await ready; }
    const [width, height] = video ? [node.videoWidth, node.videoHeight] : [node.naturalWidth, node.naturalHeight];
    const scale = Math.min(1, SIDE / Math.max(width, height));
    const canvas = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) });
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(node, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.75);
  } catch { return null; }
  finally { if (video) { node.removeAttribute("src"); node.remove(); } URL.revokeObjectURL(url); }
}
