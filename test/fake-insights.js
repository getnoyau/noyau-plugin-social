// What the Audit and Trends pages read, made up: figures of posts, public pages and the AI. Used by the unit and browser tests.
const DAY = 86_400_000;
const HOUR = 3_600_000;
const TEXTS = ["How we plan a release week #shipping #atlas", "Three shortcuts you may have missed #tips", "Behind the scenes of the new board #atlas", "One chart: time saved by each team #tips #atlas", "A quiet Sunday for the team"];
const KINDS = [["VIDEO", "REELS"], ["IMAGE", "FEED"], ["CAROUSEL_ALBUM", "FEED"]];

// Instagram: 24 posts, one every 3 days at 18:00 UTC; videos do three times better. X: 4 posts. One promoted post, to leave out.
export function measuredPosts(account, now) {
  const start = Math.floor(now / DAY) * DAY;
  const row = (id, at, text, [mediaType, mediaProductType], metrics, url, more = {}) => ({ postId: id, externalPostId: id, publishedAt: new Date(at).toISOString(), platformPostUrl: url, isAd: false, metrics, post: { content: text, mediaType, mediaProductType, mediaItems: [] }, ...more });
  if (account === "acc-x") return [2, 9, 16, 30].map((days, index) => row(`x-${index}`, start - days * DAY + 8 * HOUR, `Release note ${index + 1} #atlas`, [null, null], { views: null, impressions: 2000, reach: null, likes: 10 + index * 10, comments: 2, shares: 3, saves: null }, `https://x.com/atlas_hq/status/${index}`));
  const rows = Array.from({ length: 24 }, (_, index) => {
    const kind = KINDS[index % 3];
    const views = 4000 + (index % 5) * 700;
    return row(`ig-${index}`, start - (index * 3 + 1) * DAY + 18 * HOUR, `${TEXTS[index % 5]} (${index + 1})`, kind, { views, impressions: null, reach: views - 500, likes: Math.round(views * (index % 3 ? 0.02 : 0.07)), comments: 12, shares: 8, saves: 5 }, `https://www.instagram.com/p/ig${index}/`);
  });
  return [...rows, row("ig-ad", start - 4 * DAY, "Promoted #ad", KINDS[0], { views: 900_000, likes: 90_000, comments: 1, shares: 1, saves: 1 }, "https://www.instagram.com/p/ad/", { isAd: true })];
}

export const SOUNDS = [{ audioId: "1", title: "Night Drive", artist: "Luma" }, { id: "2", name: "Paper Boats", author: "Ondine", url: "https://www.instagram.com/reels/audio/2/" }];
export const taggedPosts = (tag, now) => [{ id: "m1", caption: `A slow piece for winter #${tag} #nocturne`, mediaType: "VIDEO", permalink: "https://www.instagram.com/reel/m1/", timestamp: new Date(now - DAY).toISOString(), likeCount: 900, commentsCount: 41 }];

const json = (value) => ({ status: 200, contentType: "application/json", text: JSON.stringify(value) });
const days = (now, uses) => uses.map((value, index) => ({ day: String(Math.floor(now / DAY - index) * 86_400), uses: String(value), accounts: String(Math.ceil(value / 2)) }));
const SUBJECTS = ["a left-hand exercise", "winter pieces", "a beginner's first recital", "sight reading every day", "the sound of an old upright"];
const RISING = [2, 40, 38, 30, 20, 18, 15];
const FALLING = [1, 10, 12, 9, 20, 22, 25];

// Public pages by address. { status, contentType, text }, like ctx.web.read.
export function publicPage(address, now = Date.now()) {
  const url = new URL(address);
  if (/(?:^|\.)(?:instagram|x|threads|facebook|linkedin)\.com$/.test(url.hostname)) throw new Error("robots.txt disallows reading this page.");
  const at = (index) => new Date(now - (index % 6) * DAY - HOUR).toISOString();
  if (url.hostname === "api.bsky.app") {
    const topic = url.searchParams.get("q").replace(/\s/g, "");
    return json({ posts: [
      ...SUBJECTS.map((subject, index) => ({ uri: `at://did:plc:${index}/app.bsky.feed.post/${topic}${index}`, author: { handle: `player${index}.bsky.social` }, record: { text: `About ${subject} #nocturne`, createdAt: at(index) }, embed: { $type: index % 2 ? "app.bsky.embed.video#view" : "app.bsky.embed.images#view" }, labels: [], likeCount: 50 - index, repostCount: 3, replyCount: 2 })),
      { uri: "at://did:plc:9/app.bsky.feed.post/adult", author: { handle: "adult.bsky.social" }, record: { text: "Labelled post", createdAt: at(0) }, labels: [{ val: "porn" }], likeCount: 9999 },
      { uri: "at://did:plc:8/app.bsky.feed.post/old", author: { handle: "old.bsky.social" }, record: { text: "Last month", createdAt: new Date(now - 30 * DAY).toISOString() }, labels: [], likeCount: 9999 },
    ] });
  }
  if (url.hostname === "public.api.bsky.app") return json({ feed: [{ post: { uri: "at://did:plc:7/app.bsky.feed.post/mine", author: { handle: "rival.bsky.social" }, record: { text: "Our new practice plan", createdAt: at(1) }, labels: [], likeCount: 4 } }, { reason: { $type: "repost" }, post: {} }] });
  if (url.hostname === "mastodon.social") {
    if (url.pathname === "/api/v2/search") return json({ hashtags: [{ name: url.searchParams.get("q").replace(/\s/g, ""), url: "https://mastodon.social/tags/piano", history: days(now, FALLING) }, { name: "pianissimonoise", url: "https://mastodon.social/tags/pianissimonoise", history: days(now, RISING) }] });
    if (url.pathname.startsWith("/api/v1/tags/")) { const name = url.pathname.split("/").at(-1); return json({ name, url: `https://mastodon.social/tags/${name}`, history: days(now, RISING) }); }
    const tag = url.pathname.split("/").at(-1);
    return json(SUBJECTS.map((subject, index) => ({ account: { acct: `learner${index}` }, content: `<p>Thinking about ${subject} <a href="#">#<span>nocturne</span></a></p>`, created_at: at(index), url: `https://mastodon.social/@learner${index}/${tag}${index}`, sensitive: index === 4, language: "en", media_attachments: [], tags: [{ name: "Nocturne" }], favourites_count: 5, reblogs_count: 1, replies_count: 0 })));
  }
  if (url.hostname === "trends.example") return { status: 200, contentType: "text/html", text: `<h1>${url.pathname}</h1><p>Published ${new Date(now - 3 * DAY).toISOString().slice(0, 10)}</p>` };
  if (url.hostname === "lemmy.world") return { status: 503, contentType: "text/html", text: "down" };
  if (url.href === "https://t.me/atlas_fr") return { status: 200, contentType: "text/html", text: '<div class="tgme_page_extra">1 204 subscribers</div>' };
  if (url.hostname === "t.me") return { status: 200, contentType: "text/html", text: `<div class="tgme_widget_message_wrap"><div data-post="pianonews/12"><a class="tgme_widget_message_photo_wrap"></a><div class="tgme_widget_message_text js-message_text" dir="auto"><b>Winter</b> pieces &amp; scores<br/>are out</div><span class="tgme_widget_message_views">1.2K</span><time datetime="${at(1)}" class="time">10:00</time></div></div>` };
  if (url.href === "https://magazine.example/") return { status: 200, contentType: "text/html", text: '<link rel="stylesheet" href="/a.css"><link rel="alternate" type="application/rss+xml" href="/feed?a=1&amp;b=2">' };
  if (url.href === "https://magazine.example/feed?a=1&b=2") return { status: 200, contentType: "application/rss+xml", text: `<?xml version="1.0"?><rss><channel><title>Magazine</title><item><title><![CDATA[Ten winter pieces &amp;amp; scores]]></title><link>https://magazine.example/winter</link><pubDate>${new Date(now - DAY).toUTCString()}</pubDate></item></channel></rss>` };
  return { status: 404, contentType: "text/html", text: "" };
}

// What a good AI would answer: it only cites what it was given.
export function aiAnswer({ system, prompt }) {
  const data = JSON.parse(prompt.slice(prompt.indexOf("{")));
  if (system.includes("recommendations")) return { recommendations: [
    { title: "Post two videos a week", action: "Turn the next two image posts into short videos on Instagram.", why: "Videos get more interactions for each view than images, see post-1 and post-999.", evidence: ["format-video", "post-1", "post-999"] },
    { title: "Keep the evening slot", action: "Publish at the hour that already works, then compare after three posts.", why: "Most of the strongest posts went out then.", evidence: [data.groups.find(({ id }) => id.startsWith("slot-")).id] },
    { title: "Use #atlas with a topic", action: "Add one precise hashtag next to #atlas in each post.", why: "It is the hashtag with the most posts behind it.", evidence: [(data.groups.find(({ id }) => id.startsWith("tag-")) || data.groups.findLast(({ id }) => id.startsWith("format-"))).id] },
    { title: "Made up", action: "Nothing in the figures supports this one.", why: "", evidence: ["format-podcast"] },
  ] };
  const about = (words) => data.posts.filter(({ text }) => text.includes(words)).map(({ id }) => id);
  return { trends: [
    ...SUBJECTS.map((subject) => ({ kind: "topic", title: `${subject[0].toUpperCase()}${subject.slice(1)}`, what: `Players write about ${subject}.`, idea: `Film one minute about ${subject}.`, items: about(subject) })),
    ...["video", "image", "text"].map((format) => ({ kind: "format", title: `Short ${format} with one idea`, what: `Posts in ${format} that hold one idea.`, idea: "Try it once this week.", items: data.posts.filter((post) => post.format === format).map(({ id }) => id) })),
    { kind: "topic", title: "Cited by nobody", what: "Rests on a post that was never given.", idea: "", items: ["p999", "p1"] },
    { kind: "topic", title: "Nocturne week", what: "Many posts share a nocturne.", idea: "Share yours.", items: about("#nocturne").slice(0, 6) },
    { kind: "topic", title: "Winter programme", what: "Programmes for the season.", idea: "List three pieces.", items: [...about("winter"), ...about("Winter")] },
  ] };
}

// The channel trends: the niche of the project, then one answer per network. Each finding names the sources a web search would give.
export function scoutAnswer({ system, prompt }, now = Date.now()) {
  if (system.includes("say what a project is about")) return { niche: "Planning tools for small product teams, with short tips and behind-the-scenes posts.", audience: "Founders and product managers", language: "en" };
  const data = JSON.parse(prompt.slice(prompt.indexOf("{")));
  const day = (days) => new Date(now - days * DAY).toISOString().slice(0, 10);
  const source = (slug, days = 3) => ({ url: `https://trends.example/${slug}`, title: `Report: ${slug.replace(/-/g, " ")}`, date: day(days), source: "Trends Example" });
  if (data.network === "X") return { readable: false, note: "X does not let its posts be read without signing in.", general: [], niche: [] };
  const name = data.network.split(" ")[0];
  return {
    readable: true, note: "",
    general: [
      { title: `Stickman animations on ${name}`, format: "Short animated video", why: "Simple drawn characters explain one idea in seconds and are shared widely.", links: [source(`${name.toLowerCase()}-stickman`), { url: `https://www.instagram.com/reel/stick${name}/`, title: "Example reel", date: day(2), source: "@stickstudio" }], idea: "Animate a stickman planning a release week in 15 seconds." },
      { title: "The 'expectation vs reality' meme", format: "Two-panel meme", why: "A familiar template makes a work truth funny at once.", links: [source(`${name.toLowerCase()}-meme`, 10)], idea: "Expectation: the plan. Reality: the board on Friday." },
      { title: "Made-up format", format: "None", why: "No source exists for this one at all.", links: [{ url: "https://nowhere.example/invented", title: "Invented", date: day(1), source: "Nowhere" }], idea: "Never shown." },
      { title: "Too old to count", format: "Old", why: "Its only source is two years old.", links: [source("old-format", 700)], idea: "Never shown." },
    ],
    niche: [
      { title: "Founders sharing their weekly board", format: "Screenshot carousel", why: "Product teams like seeing a real plan, flaws included.", links: [source(`${name.toLowerCase()}-boards`, 5), source(`${name.toLowerCase()}-boards-2`, 6)], idea: "Post this week's board in three slides with one lesson each." },
    ],
  };
}
