import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { followersInPage, parseCount, readPublicFollowers } from "../lib/public-page.js";

test("counts: exact, rounded and localised", () => {
  for (const [text, value, approx] of [["12 345", 12345, false], ["8,926,610", 8926610, false], ["1.2M", 1_200_000, true], ["46,9 M", 46_900_000, true], ["7.0K", 7000, true], ["0", 0, false]]) assert.deepEqual(parseCount(text), { value, approx }, text);
  assert.equal(parseCount("many"), null);
});

test("follower counts in public pages", () => {
  assert.deepEqual(followersInPage("telegram", `<div class="tgme_page_extra">12 345 subscribers</div>`), { value: 12345, approx: false });
  assert.equal(followersInPage("telegram", `<div class="tgme_page_description">Join 900 followers</div>`), null);
  assert.deepEqual(followersInPage("tiktok", `"stats":{"followerCount":4321,`), { value: 4321, approx: false });
  assert.deepEqual(followersInPage("youtube", `"content":"9 M abonnés" "pageHeaderViewModel":{"title":"1 M subscribers club","metadata":{"contentMetadataViewModel":{"content":"46,9 M d’abonnés"}}}`), { value: 46_900_000, approx: true });
  assert.deepEqual(followersInPage("threads", `<meta name="description" content="1.5K Followers • 12 Threads">`), { value: 1500, approx: true });
  assert.equal(followersInPage("instagram", "<title>Login</title>"), null);
});

// Saved from real pages, with other names.
const saved = (name) => readFileSync(new URL(`pages/${name}.html`, import.meta.url), "utf8");

test("a Telegram group counts its members, never those online", () => {
  assert.deepEqual(followersInPage("telegram", saved("telegram-group")), { value: 7560, approx: false });
  for (const text of ["7 560 membres, 26 en ligne", "7 560 Mitglieder, 26 online", "7 560 miembros, 26 en línea"]) assert.deepEqual(followersInPage("telegram", `<div class="tgme_page_extra">${text}</div>`), { value: 7560, approx: false }, text);
  assert.deepEqual(followersInPage("telegram", `<div class="tgme_page_extra">1 member</div>`), { value: 1, approx: false });
  assert.equal(followersInPage("telegram", `<div class="tgme_page_extra">26 online</div>`), null);
  assert.equal(followersInPage("threads", `<meta name="description" content="A club of 900 members">`), null, "only Telegram calls followers members");
});

test("a YouTube channel gives the count of its own header, not of another channel", () => {
  const page = saved("youtube-channel");
  assert.deepEqual(followersInPage("youtube", page), { value: 27, approx: false });
  assert.equal(followersInPage("youtube", page.replace("27\u00a0abonnés, ", "")), null, "a hidden count is not replaced by another channel's");
});

test("a site that refuses gives a clear message, without its technical error", async () => {
  const ctx = { web: { read: async () => { throw new Error("robots.txt for www.instagram.com disallows reading this page."); } } };
  await assert.rejects(readPublicFollowers(ctx, { network: "instagram", handle: "atlas" }), /Instagram does not let Noyau read this page\. Link the account to a connected service instead\./);
});
