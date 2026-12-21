import assert from "node:assert/strict";
import test from "node:test";
import { atHandle, NETWORKS, parseProfile, readHandle, sameHandle } from "../lib/networks.js";
import { at } from "../ui-src/format.js";
import { readFile } from "../lib/agents.js";

test("profile links of every network are read", () => {
  for (const [url, network, handle] of [
    ["https://www.instagram.com/atlas.app/", "instagram", "atlas.app"],
    ["https://www.tiktok.com/@atlas", "tiktok", "atlas"],
    ["https://twitter.com/atlas_hq", "x", "atlas_hq"],
    ["x.com/atlas_hq?ref=site", "x", "atlas_hq"],
    ["https://www.youtube.com/@atlas-tv", "youtube", "atlas-tv"],
    ["https://youtube.com/channel/UC0123456789012345678901", "youtube", "channel/UC0123456789012345678901"],
    ["https://m.facebook.com/atlas.page", "facebook", "atlas.page"],
    ["https://www.linkedin.com/company/atlas/", "linkedin", "company/atlas"],
    ["https://www.threads.net/@atlas.app", "threads", "atlas.app"],
    ["https://t.me/s/atlas_news", "telegram", "atlas_news"],
  ]) assert.deepEqual(parseProfile(url), { network, handle }, url);
});

test("posts, share buttons, invites and other sites are not profiles", () => {
  for (const url of ["https://x.com/atlas/status/12", "https://x.com/intent", "https://twitter.com/share", "https://www.instagram.com/p/abc", "https://www.instagram.com/reel", "https://www.facebook.com/sharer/sharer.php", "https://facebook.com/profile.php", "https://www.youtube.com/watch", "https://www.linkedin.com/shareArticle", "https://t.me/joinchat/abc", "https://t.me/+abc", "https://notx.com/atlas", "https://x.com.evil.org/atlas", "nonsense", ""]) assert.equal(parseProfile(url), null, url);
});

test("a typed handle accepts @name, name and the link of the same network only", () => {
  assert.equal(readHandle("x", " @atlas_hq "), "atlas_hq");
  assert.equal(readHandle("x", "https://x.com/atlas_hq"), "atlas_hq");
  assert.equal(readHandle("x", "https://instagram.com/atlas"), null);
  assert.equal(readHandle("linkedin", "atlas"), "company/atlas");
  for (const [network, value] of [["x", ""], ["x", "a b"], ["x", "../../etc"], ["telegram", "1ab"], ["none", "atlas"]]) assert.ok(!readHandle(network, value), value);
  assert.ok(sameHandle("company/Atlas", "atlas"));
});

test("a LinkedIn slug with accents is one handle, typed, pasted as a link or percent-encoded", async () => {
  const handle = "in/léo-mesbah";
  // "e" + combining accent, as some keyboards type it, is the same letter.
  for (const input of [handle, "in/l%C3%A9o-mesbah", "in/le\u0301o-mesbah", "https://www.linkedin.com/in/léo-mesbah/", "https://www.linkedin.com/in/l%C3%A9o-mesbah", "linkedin.com/in/l%c3%a9o-mesbah?trk=x"]) assert.equal(readHandle("linkedin", input), handle, input);
  assert.equal(readHandle("linkedin", "in/l%ZZo"), null, "a broken encoding is refused, not saved");
  assert.equal(readHandle("linkedin", "in/léo mesbah"), null);
  assert.equal(NETWORKS.linkedin.url(handle), "https://www.linkedin.com/in/l%C3%A9o-mesbah/");
  assert.equal(NETWORKS.linkedin.url("in/l%C3%A9o-mesbah"), "https://www.linkedin.com/in/l%C3%A9o-mesbah/", "a handle saved encoded is not encoded twice");
  assert.ok(sameHandle("in/L%C3%A9o-Mesbah", handle), "a handle saved encoded before is the same account");
  assert.deepEqual([atHandle("in/l%C3%A9o-mesbah"), at("in/l%C3%A9o-mesbah"), at(handle)], [handle, handle, handle]);
  // The agents' file may write either form: its entries read as the account added here.
  const file = { version: 1, accounts: [{ network: "linkedin", handle: "in/l%C3%A9o-mesbah", days: { "2026-03-01": { followers: 10 } } }], planned: [{ network: "linkedin", handle: "https://www.linkedin.com/in/l%C3%A9o-mesbah/", at: "2026-03-05T10:00:00Z", title: "Launch" }] };
  const read = await readFile({ noyau: { projects: { data: async () => ({ data: file, updatedAt: "2026-03-01T12:00:00Z" }) } } }, "project-abc-0a1b2c", Date.parse("2026-03-02T00:00:00Z"));
  assert.deepEqual([read.accounts[0].handle, read.planned[0].handle], [handle, handle]);
});
