// Background check of planned posts: sends the ones Social keeps itself, reads the result of the ones whose time has come, and tells the user once when a network refused one.
import { sendDue } from "./connections.js";
import { NETWORKS } from "./networks.js";
import { checkDue, postsProjects, saveTold } from "./posts.js";
import { usedThumbs } from "./profile.js";
import { nameOf } from "./providers/index.js";
import { pruneThumbs } from "./thumbs.js";

const LATE_MS = 3 * 86_400_000;
const PRUNE_MS = 86_400_000;
const PRUNED = "thumbs-pruned";
const list = new Intl.ListFormat("en", { type: "conjunction" });
const names = (results) => list.format([...new Set(results.map(({ network }) => NETWORKS[network].label))]);
const excerpt = (text) => { const line = text.replace(/\s+/g, " ").trim(); return line.length > 80 ? `${line.slice(0, 79)}…` : line; };

export function failureNotice(post) {
  const results = post.results || [];
  const sent = results.filter(({ status }) => status === "published");
  const refused = results.filter(({ status }) => status !== "published");
  const reason = refused.find(({ error }) => error)?.error;
  return {
    title: sent.length ? `Post not published on ${names(refused)}` : "Scheduled post not published",
    body: [sent.length ? `Published on ${names(sent)}.` : "", `${refused.length ? names(refused) : nameOf(post.provider)}: ${(reason || "the post was refused").replace(/\.$/, "")}.`, post.text.trim() ? `“${excerpt(post.text)}”` : ""].filter(Boolean).join(" "),
  };
}

export async function watchPosts(ctx, now = Date.now()) {
  await sendDue(ctx, now);
  for (const project of await postsProjects(ctx)) {
    const posts = await checkDue(ctx, project, now);
    for (const post of posts.filter(({ status, told, at }) => status === "failed" && !told && at && now - Date.parse(at) < LATE_MS)) {
      await ctx.noyau.notify({ ...failureNotice(post), view: "social", item: `${project}/${post.id}`, tag: `failed-${post.id}` });
      await saveTold(ctx, project, post.id);
    }
  }
  if (now - ((await ctx.storage.get(PRUNED))?.at || 0) > PRUNE_MS) {
    await pruneThumbs(ctx, await usedThumbs(ctx), now);
    await ctx.storage.set(PRUNED, { at: now });
  }
}
