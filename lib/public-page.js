// Follower count shown on a public profile page. ctx.web.read follows robots.txt: a site that refuses is left alone.
import { NETWORKS } from "./networks.js";

const COUNT = String.raw`(\d[\d.,\s\u00a0\u202f]*(?:[KMB]|Md)?)`;
const PEOPLE = String.raw`(?:d[’'])?(?:followers|subscribers|abonnés|abonnenten|seguidores|suscriptores)`;
const FOLLOWERS = new RegExp(`${COUNT}[\\s\\u00a0\\u202f]*${PEOPLE}`, "i");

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

export function followersInPage(network, html) {
  if (network === "tiktok") {
    const found = /"followerCount":(\d+)/.exec(html);
    // TikTok rounds large counts in its pages.
    return found ? { value: Number(found[1]), approx: Number(found[1]) >= 10_000 && Number(found[1]) % 100 === 0 } : null;
  }
  let text = meta(html);
  if (network === "telegram") text = /tgme_page_extra">([^<]*)</.exec(html)?.[1] || "";
  if (network === "youtube") {
    // The channel header only: other channels with their own counts appear elsewhere in the page.
    const start = html.indexOf('"pageHeaderViewModel"');
    text = start < 0 ? "" : html.slice(start, start + 20_000);
  }
  const found = FOLLOWERS.exec(text);
  return found ? parseCount(found[1]) : null;
}

export async function readPublicFollowers(ctx, { network, handle }) {
  const name = NETWORKS[network].label;
  let page;
  try { page = await ctx.web.read(NETWORKS[network].url(handle)); }
  catch { throw new Error(`${name} does not let Noyau read this page. Link the account to a connected service instead.`); }
  const count = page.status === 200 ? followersInPage(network, page.text) : null;
  if (!count) throw new Error(page.status === 404 ? `${name} has no public page for this account. Check the handle.` : `${name} does not show a follower count on this page. Link the account to a connected service instead.`);
  return count;
}
