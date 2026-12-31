// The audit and the trends are written in the background: a page only asks for them and follows their state.
import { fail } from "./errors.js";
import { exclusive } from "./queue.js";

const TASK = "insights";
const RUN_MAX_MS = 5 * 60_000;
const ROUNDS_MAX = 5;
// Noyau stops a task after ten minutes: nothing new is started when too little time is left.
const START_BEFORE_MS = 6 * 60_000;

export const patch = (ctx, key, change) => exclusive(key, async () => {
  const next = change((await ctx.storage.get(key)) || {});
  await ctx.storage.set(key, next);
  return next;
});

export const isRunning = ({ askedAt = 0, startedAt = 0, finishedAt = 0 }, now = Date.now()) => Math.max(askedAt, startedAt) > finishedAt && now - Math.max(askedAt, startedAt) < RUN_MAX_MS;
const isAsked = ({ askedAt = 0, startedAt = 0 }) => askedAt > startedAt;

export async function ask(ctx, key, change = {}) {
  // Always after the last run, even within the same millisecond: an equal time would read as already done.
  const saved = await patch(ctx, key, (before) => ({ ...before, ...change, askedAt: Math.max(Date.now(), (before.startedAt || 0) + 1, (before.finishedAt || 0) + 1) }));
  await ctx.schedules.run(TASK);
  return saved;
}

// A request that arrived while the task was ending is picked up by the next look at the page.
export async function follow(ctx, saved) {
  if (saved && isAsked(saved) && isRunning(saved)) await ctx.schedules.run(TASK);
}

// `jobs`: { prefix, due(saved, now), run(ctx, project, saved, now) → what to save }. One failure never stops the others.
export async function runInsights(ctx, jobs) {
  const began = Date.now();
  for (let round = 0; round < ROUNDS_MAX; round += 1) {
    const work = [];
    for (const key of await ctx.storage.list()) {
      const job = jobs.find(({ prefix }) => key.startsWith(prefix));
      const saved = job && await ctx.storage.get(key);
      if (saved && (isAsked(saved) || (round === 0 && job.due(saved, began)))) work.push({ key, job, asked: isAsked(saved) });
    }
    if (!work.length) return;
    // Somebody is waiting for what was asked.
    for (const { key, job } of work.sort((a, b) => Number(b.asked) - Number(a.asked))) {
      if (Date.now() - began > START_BEFORE_MS) return;
      let saved;
      await patch(ctx, key, (before) => { saved = { ...before, startedAt: Math.max(Date.now(), before.askedAt || 0) }; return saved; });
      let result;
      try { result = { error: null, ...await job.run(ctx, key.slice(job.prefix.length), saved, Date.now()) }; }
      catch (failure) { result = { error: reason(failure, "This could not be prepared. Try again.") }; }
      await patch(ctx, key, (before) => ({ ...before, ...result, finishedAt: Math.max(saved.startedAt, Date.now()) }));
    }
  }
}

// Errors of Noyau itself only keep their code on the way to the plugin.
const READABLE = ["ai-disabled", "ai-unavailable", "ai-failed", "ai-invalid", "rate-limited"];
export const reason = (failure, otherwise) => (failure.statusCode || READABLE.includes(failure.code) ? failure.message : otherwise);

// `check` turns the answer into what is kept, or null when it is not good enough: the AI then gets one more try.
export async function askAi(ctx, request, check, refusal) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const { json } = await ctx.ai.complete({ ...request, json: true });
      const kept = check(json);
      if (kept) return kept;
      if (attempt === 2) throw fail(refusal, 502, "ai-refused");
    } catch (failure) { if (attempt === 2 || failure.code !== "ai-invalid") throw failure; }
  }
}

// What the AI says is data: only the expected fields are kept, as short text.
export const line = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
