// Text limits of each network, shown while writing. The service checks the post again before it is planned.
const LIMITS = { instagram: 2200, tiktok: 2200, x: 280, youtube: 5000, facebook: 63_206, linkedin: 3000, threads: 500, telegram: 4096, reddit: 40_000 };
const TELEGRAM_CAPTION = 1024;
const light = (code) => code <= 4351 || (code >= 8192 && code <= 8205) || (code >= 8208 && code <= 8223) || (code >= 8242 && code <= 8247);

// X counts a link as 23 characters, and emoji or Asian characters as 2.
export function textLength(network, text) {
  if (network !== "x") return [...text].length;
  return [...text.replace(/https?:\/\/\S+/g, "x".repeat(23))].reduce((sum, letter) => sum + (light(letter.codePointAt(0)) ? 1 : 2), 0);
}
export const textLimit = (network, hasMedia) => (network === "telegram" && hasMedia ? TELEGRAM_CAPTION : LIMITS[network]);

const TYPES = { mp4: "video", mov: "video", webm: "video", m4v: "video", avi: "video", gif: "gif", pdf: "document" };
export function mediaType(url) {
  try { return TYPES[new URL(url).pathname.split(".").at(-1).toLowerCase()] || "image"; } catch { return "image"; }
}

export const STATUS = { draft: "Draft", scheduled: "Scheduled", approval: "Waiting for approval", publishing: "Publishing", published: "Published", failed: "Failed", cancelled: "Cancelled", automatic: "Automatic" };
