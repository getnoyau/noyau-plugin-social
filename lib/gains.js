// Some services only give the running totals of each post. What a post gained in a day is today's total minus the one of the day before.
import { dayOf, RATE_DAYS } from "./stats.js";

const FIGURES = ["views", "reach", "likes", "comments", "shares", "saves"];
const LONGEST_GAP_MS = RATE_DAYS * 86_400_000;

// saved: { base, last }, two readings { at, posts: { id: totals } }. `base` is the last reading of an earlier day.
export function nextTotals(saved, posts, at) {
  const last = { at, posts: Object.fromEntries(posts.map(({ id, at: _at, ...values }) => [id, values])) };
  if (!saved) return { base: null, last };
  if (dayOf(saved.last.at) === dayOf(at)) return { base: saved.base, last };
  // After a long break the gain of several weeks would land on one day.
  return { base: at - saved.last.at > LONGEST_GAP_MS ? null : saved.last, last };
}

// What the posts gained since `base`. A post older than `base` and not in it has an unknown past: it is left out.
export function gainsOf(base, posts) {
  const gains = {};
  let unseen = false;
  for (const post of base ? posts : []) {
    const before = base.posts[post.id];
    if (!before && !(Date.parse(post.at) >= base.at)) continue;
    const gained = {};
    for (const name of FIGURES) {
      if (post[name] === undefined || (before && before[name] === undefined)) continue;
      gained[name] = Math.max(0, post[name] - (before?.[name] || 0));
      gains[name] = (gains[name] || 0) + gained[name];
    }
    if (gained.views === undefined && FIGURES.slice(2).some((name) => gained[name])) unseen = true;
  }
  // Interactions without the views they came with would make the engagement rate too high.
  if (unseen) delete gains.views;
  return gains;
}
