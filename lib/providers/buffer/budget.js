// Buffer counts every request of an account, all its keys together, and past a daily or monthly limit it spends credits the owner paid for.
// So this plugin counts too, and stops before: a limit is a message, never a credit. Buffer's own headers win when Noyau passes them on.
import { exclusive } from "../../queue.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const KEY = "buffer.usage";
const WINDOWS = { "15m": { ms: 15 * MINUTE, label: "15 minutes" }, "24h": { ms: DAY, label: "one day" }, "30d": { ms: 30 * DAY, label: "30 days" } };
// What is assumed until Buffer says more. The monthly limit grows with the channels, up to a maximum.
const PLANS = { free: { "15m": 150, "24h": 600, channel: 1000, most: 3000 }, paid: { "15m": 450, "24h": 1800, channel: 3000, most: 30_000 } };
// Reads leave this part of each limit to the posts the user schedules.
const RESERVE = 0.1;
// How long to wait after a refusal that does not say it.
const RETRY = { "15m": 15 * MINUTE, "24h": HOUR, "30d": 6 * HOUR };

const hourOf = (time) => new Date(time).toISOString().slice(0, 13);
const quotas = ({ free = true, channels = 1 } = {}) => {
  const plan = PLANS[free ? "free" : "paid"];
  return { "15m": plan["15m"], "24h": plan["24h"], "30d": Math.min(plan.most, plan.channel * Math.max(1, channels)) };
};

function lasting(ms) {
  if (ms < HOUR) { const minutes = Math.max(1, Math.ceil(ms / MINUTE)); return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`; }
  const [size, unit] = ms < 2 * DAY ? [HOUR, "hour"] : [DAY, "day"];
  const value = Math.ceil(ms / size);
  return `${value} ${unit}${value === 1 ? "" : "s"}`;
}

const reached = (name, until, now, kept) => Object.assign(new Error(kept
  ? `Almost all of Buffer's requests for ${WINDOWS[name].label} are used. Social keeps the last ones for your posts and shows what it last read. It reads again in about ${lasting(until - now)}.`
  : `Buffer's limit of requests for ${WINDOWS[name].label} is reached. Try again in about ${lasting(until - now)}.`), { statusCode: 429, code: "busy", explained: true });

// When enough of the counted requests are old enough to leave the window.
function freedAt(times, over, ms) {
  let left = over;
  for (const [time, count] of times) { left -= count; if (left <= 0) return time + ms; }
  return times.length ? times.at(-1)[0] + ms : 0;
}

const read = async (ctx) => ({ recent: [], hours: {}, seen: {}, stopped: null, plan: {}, ...await ctx.storage.get(KEY) });

// Counts one request before it is sent, or throws. `urgent`: the user is waiting for it, so the reserve can be used.
export const spend = (ctx, { urgent }) => exclusive(KEY, async () => {
  const now = Date.now();
  const usage = await read(ctx);
  if (usage.stopped && usage.stopped.until > now) throw reached(usage.stopped.window, usage.stopped.until, now, false);
  usage.recent = usage.recent.filter((time) => time > now - WINDOWS["15m"].ms);
  usage.hours = Object.fromEntries(Object.entries(usage.hours).filter(([hour]) => hour > hourOf(now - WINDOWS["30d"].ms)));
  const hours = Object.entries(usage.hours).sort(([a], [b]) => a.localeCompare(b)).map(([hour, count]) => [Date.parse(`${hour}:00:00Z`) + HOUR, count]);
  const assumed = quotas(usage.plan);
  for (const [name, { ms }] of Object.entries(WINDOWS)) {
    const seen = usage.seen[name]?.until > now ? usage.seen[name] : null;
    const quota = usage.seen[name]?.quota || assumed[name];
    const times = name === "15m" ? usage.recent.map((time) => [time, 1]) : hours.filter(([time]) => time > now - ms);
    const used = seen ? quota - seen.left : times.reduce((total, [, count]) => total + count, 0);
    const allowed = urgent ? quota : Math.floor(quota * (1 - RESERVE));
    if (used >= allowed) throw reached(name, seen ? seen.until : freedAt(times, used - allowed + 1, ms), now, !urgent && used < quota);
  }
  for (const seen of Object.values(usage.seen)) if (seen.until > now) seen.left -= 1;
  usage.recent.push(now);
  usage.hours[hourOf(now)] = (usage.hours[hourOf(now)] || 0) + 1;
  await ctx.storage.set(KEY, { ...usage, stopped: null });
});

// What Buffer says is left, when the headers are there: RateLimit: "15m"; r=98; t=897, and RateLimit-Policy: "15m"; q=150.
export async function learn(ctx, headers) {
  const left = [...(headers.get("ratelimit") || "").matchAll(/"(15m|24h|30d)"\s*;\s*r=(-?\d+)\s*;\s*t=(\d+)/g)];
  if (!left.length) return;
  const policies = new Map([...(headers.get("ratelimit-policy") || "").matchAll(/"(15m|24h|30d)"\s*;\s*q=(\d+)/g)].map(([, name, quota]) => [name, Number(quota)]));
  const now = Date.now();
  await exclusive(KEY, async () => {
    const usage = await read(ctx);
    for (const [, name, r, t] of left) {
      const quota = policies.get(name) || usage.seen[name]?.quota || quotas(usage.plan)[name];
      usage.seen[name] = { left: Math.max(0, Number(r)), until: now + Number(t) * 1000, quota: Math.max(quota, Number(r)) };
    }
    await ctx.storage.set(KEY, usage);
  });
}

// Buffer refused for a limit: nothing more is sent until it lifts. Returns the error to show.
export async function stop(ctx, window, retryAfter) {
  const now = Date.now();
  const name = WINDOWS[window] ? window : "15m";
  const until = now + (retryAfter > 0 ? retryAfter * 1000 : RETRY[name]);
  await exclusive(KEY, async () => ctx.storage.set(KEY, { ...await read(ctx), stopped: { window: name, until } }));
  return reached(name, until, now, false);
}

export const setPlan = (ctx, plan) => exclusive(KEY, async () => ctx.storage.set(KEY, { ...await read(ctx), plan }));
export const forgetUsage = (ctx) => exclusive(KEY, () => ctx.storage.delete(KEY));
