// Follower count shown on a public profile page. ctx.web.read follows robots.txt: a site that refuses is left alone.
import { NEEDS_SERVICE } from "./account-state.js";
import { NETWORKS } from "./networks.js";
import { readPage } from "./web.js";

const COUNT = String.raw`(\d[\d.,\s\u00a0\u202f]*(?:[KMB]|Md)?)`;
const PEOPLE = "followers?|subscribers?|abonnés?|abonnent(?:en)?|seguidor(?:es)?|suscriptor(?:es)?";
// Telegram groups have members; elsewhere the word may be about anything.
const MEMBERS = "members?|membres?|mitglied(?:er)?|miembros?";
const counted = (words) => new RegExp(`${COUNT}[\\s\\u00a0\\u202f]*(?:d[’'])?(?:${words})`, "i");
const FOLLOWERS = counted(PEOPLE);
const FOLLOWERS_OR_MEMBERS = counted(`${PEOPLE}|${MEMBERS}`);

// "12 345" → exact; "1.2M" or "46,9 M" → rounded by the site.
export function parseCount(text) {
  const found = /^([\d.,\s\u00a0\u202f]*\d)[\s\u00a0\u202f]*(K|M|B|Md)?$/i.exec(String(text).trim());
  if (!found) return null;
  const digits = found[1].replace(/[\s\u00a0\u202f]/g, "");
  if (!found[2]) return { value: Number(digits.replace(/[.,]/g, "")), approx: false };
  const scale = { k: 1e3, m: 1e6, b: 1e9, md: 1e9 }[found[2].toLowerCase()];
  return { value: Math.round(Number(digits.replace(",", ".")) * scale), approx: true };
}

const meta = (html) => [...html.matchAll(/<meta[^>]+(?:name|property)="(?:og:)?description"[^>]+content="([^"]*)"/gi)].map((found) => found[1]).join(" | ");

// The line under a YouTube channel's name. The header is also named in a list far before it, its title and description are free text,
// and other channels with their own counts appear elsewhere in the page.
function channelLine(html) {
  const header = html.indexOf('"pageHeaderViewModel":{');
  const start = header < 0 ? -1 : html.indexOf('"contentMetadataViewModel":{', header);
  if (start < 0) return "";
  const ends = ['"actions":{', '"description":{', '"pageHeaderViewModel"'].map((name) => html.indexOf(name, start)).filter((end) => end > 0);
  return html.slice(start, Math.min(start + 20_000, ...ends));
}

export function followersInPage(network, html) {
  if (network === "tiktok") {
    const found = /"followerCount":(\d+)/.exec(html);
    // TikTok rounds large counts in its pages.
    return found ? { value: Number(found[1]), approx: Number(found[1]) >= 10_000 && Number(found[1]) % 100 === 0 } : null;
  }
  let text = meta(html);
  if (network === "telegram") text = /tgme_page_extra">([^<]*)</.exec(html)?.[1] || "";
  if (network === "youtube") text = channelLine(html);
  const found = (network === "telegram" ? FOLLOWERS_OR_MEMBERS : FOLLOWERS).exec(text);
  return found ? parseCount(found[1]) : null;
}

export async function readPublicFollowers(ctx, { network, handle }) {
  const name = NETWORKS[network].label;
  let page;
  try { page = await readPage(ctx, NETWORKS[network].url(handle)); }
  catch { throw Object.assign(new Error(`${name} does not let Noyau read this page. Link the account to a connected service instead.`), { code: NEEDS_SERVICE }); }
  const count = page.status === 200 ? followersInPage(network, page.text) : null;
  if (!count && page.status === 404) throw new Error(`${name} has no public page for this account. Check the handle.`);
  if (!count) throw Object.assign(new Error(`${name} does not show a follower count on this page. Link the account to a connected service instead.`), { code: NEEDS_SERVICE });
  return count;
}
