import assert from "node:assert/strict";
import test from "node:test";
import { parseProfile, readHandle, sameHandle } from "../lib/networks.js";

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
