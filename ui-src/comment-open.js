// How the page opens the site where a person publishes a prepared comment. Pure.
const xPost = (address) => { try { const url = new URL(address); return /(?:^|\.)(?:x|twitter)\.com$/.test(url.hostname) ? url.pathname.match(/\/status\/(\d+)/)?.[1] || null : null; } catch { return null; } };

// X alone documents an address that opens an answer already written: docs.x.com/x-for-websites/post-button/guides/web-intent
// An answer under the project's own post goes to the comment itself, a post of its own on X. Without its number, a reply to the post would land in the wrong place.
export function writtenAnswer(card) {
  const comment = /^\d{5,25}$/.test(card.parentCommentId || "") ? card.parentCommentId : xPost(card.parentCommentId);
  const post = card.network === "x" && (card.kind === "ownAnswer" ? comment : xPost(card.url));
  return post ? `https://x.com/intent/tweet?in_reply_to=${post}&text=${encodeURIComponent(card.text)}` : null;
}

// Noyau counts the comment before the person leaves for the site, so that two tabs never pass its limits. A site that did not open gives the place back.
export async function openCard(card, { mark, open, settle }) {
  if (card.status === "ready") await mark(card.id);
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
