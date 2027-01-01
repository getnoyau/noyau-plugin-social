// How the page opens the site where a person publishes a prepared comment, and why it waits. Pure.
import { momentText } from "./comment-setup.js";

const xPost = (address) => { try { const url = new URL(address); return /(?:^|\.)(?:x|twitter)\.com$/.test(url.hostname) ? url.pathname.match(/\/status\/(\d+)/)?.[1] || null : null; } catch { return null; } };

// X alone documents an address that opens an answer already written: docs.x.com/x-for-websites/post-button/guides/web-intent
// An answer under the project's own post goes to the comment itself, a post of its own on X. Without its number, a reply to the post would land in the wrong place.
export function writtenAnswer(card) {
  const comment = /^\d{5,25}$/.test(card.parentCommentId || "") ? card.parentCommentId : xPost(card.parentCommentId);
  const post = card.network === "x" && (card.kind === "ownAnswer" ? comment : xPost(card.url));
  return post ? `https://x.com/intent/tweet?in_reply_to=${post}&text=${encodeURIComponent(card.text)}` : null;
}

// Noyau counts the comment before the person leaves for the site, so that two tabs never pass its limits. A site that did not open gives the place back.
// `anyway`: the person goes before the spacing ends.
export async function openCard(card, { mark, open, settle, anyway = false }) {
  if (card.status === "ready") await mark(card.id, anyway);
  let failure = null;
  try { if ((await open(writtenAnswer(card) || card.url))?.opened === false) failure = new Error("The page was not opened."); } catch (error) { failure = error; }
  if (!failure) return;
  if (card.status === "ready") await settle(card.id, "notSent").catch(() => { throw new Error(`${failure.message} Nothing was published: press Not sent to try again.`); });
  throw failure;
}

export function pasteKeys({ platform = "", userAgent = "", maxTouchPoints = 0 } = {}) {
  if (/iPhone|iPad|Android/.test(userAgent) || (/Mac/.test(platform) && maxTouchPoints > 1)) return "";
  return /Mac/.test(platform) ? " with Cmd+V" : " with Ctrl+V";
}
// What the person does on the site, and with which account.
export function publishNote(card, { account = "", keys = "", isCopied = true } = {}) {
  const who = account || "the account of this project";
  if (writtenAnswer(card)) return `X opens with your text already written and answers with the account active in your browser. Check that it is ${who}, then press Post.`;
  return isCopied ? `Your text is copied when the post opens. Paste it${keys}, as ${who}.` : `Your text could not be copied. Select it above, copy it, then paste it on the post as ${who}.`;
}

// Why the button is grey, and until when. An older Noyau gives no `reason`, only the time.
const HELD = {
  spacing: (network) => `Noyau leaves 30 minutes between two comments on ${network} so the account does not look like spam.`,
  daily: (network) => `The daily number you chose for ${network} is reached.`,
  author: () => "Noyau leaves 7 days between two comments to the same person.",
  community: () => "Noyau leaves 7 days between two comments in the same subreddit.",
};
const BLOCKED = {
  paused: () => "Comments are paused or not started: start or resume them at the top of this page.",
  off: (network) => `${network} is off: turn it on under Networks.`,
  refusedPause: (network) => `${network} refused a comment: Noyau rests there for 48 hours.`,
  refusedTwice: (network) => `${network} refused two comments in 30 days: resume it under Networks.`,
  senderMissing: (network) => `The official ${network} API is not connected: connect it under Networks.`,
  rulesMissing: () => "The rules of this subreddit are not known yet: paste them in Noyau.",
  rulesOld: () => "The rules of this subreddit are over 90 days old: paste them again in Noyau.",
  notAllowed: () => "This subreddit is not marked as allowed.",
};
export function waitNote({ code, until, reason }, network, options) {
  const why = code === "wait" ? HELD[reason]?.(network) || `Noyau spaces the comments on ${network} and keeps to the daily number you chose, so the account does not look like spam.` : BLOCKED[code]?.(network) || "This comment has to wait.";
  return until ? `Available ${momentText(until, options).replace(/^today /, "")}. ${why}` : why;
}
