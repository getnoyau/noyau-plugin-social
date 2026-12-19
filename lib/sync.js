// Daily snapshots: one per account and per day, from Zernio first, then from the public profile page.
import { allAccounts, historyKey } from "./accounts.js";
import { readPublicFollowers } from "./public-page.js";
import { addDays, dayOf } from "./stats.js";
import { metricValues, zernio } from "./zernio.js";

const STATUS = "status";
export const ZERNIO_KEY = "zernio-key";
const FIRST_READ_DAYS = 89;
// Networks revise recent days: read them again.
const REVISED_DAYS = 3;
const KEPT_DAYS = 400;
const BATCH = 25;
const RUN_MAX_MS = 10 * 60_000;
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

export async function readStatus(ctx, now = Date.now()) {
  const status = (await ctx.storage.get(STATUS)) || {};
  return { finishedAt: status.finishedAt || null, accounts: status.accounts || {}, error: status.error || null, running: Boolean(status.startedAt) && now - status.startedAt < RUN_MAX_MS };
}

// Starts a run now. `force` reads every account again, even if today's snapshot exists.
// A run already in progress sees `again` when it ends and starts over, so a new account never waits for the next one.
export async function requestRun(ctx, { force = false } = {}) {
  const status = (await ctx.storage.get(STATUS)) || {};
  await ctx.storage.set(STATUS, { ...status, startedAt: Date.now(), again: true, force: force || status.force === true });
  await ctx.schedules.run("snapshots");
}

async function saveDays(ctx, account, source, days, today) {
  // Removed while the figures were being read: keep nothing.
  if (!(await allAccounts(ctx)).some(({ id }) => id === account.id)) return;
  const history = (await ctx.storage.get(historyKey(account.id))) || {};
  for (const [date, values] of days) history[date] = { ...history[date], [source]: { ...history[date]?.[source], ...values } };
  const oldest = addDays(today, -KEPT_DAYS);
  await ctx.storage.set(historyKey(account.id), Object.fromEntries(Object.entries(history).filter(([date]) => date >= oldest)));
}

async function readZernio(ctx, key, accounts, { today, at, histories, wait }) {
  const client = zernio(ctx, key, { wait });
  const connected = new Map((await client.accounts()).map((item) => [item.id, item]));
  const results = {};
  const readable = accounts.filter((account) => {
    if (connected.has(account.zernioId)) return true;
    results[account.id] = { ok: false, error: "This account is no longer connected to Zernio. Connect it again there, or edit it here." };
    return false;
  });
  for (let index = 0; index < readable.length; index += BATCH) {
    const batch = readable.slice(index, index + BATCH);
    const starts = batch.map(({ id }) => {
      const last = Object.keys(histories.get(id)).filter((date) => histories.get(id)[date].zernio).sort().at(-1);
      return last ? addDays(last, -REVISED_DAYS) : addDays(today, -FIRST_READ_DAYS);
    });
    const oldest = [...starts, today].sort()[0];
    const from = oldest < addDays(today, -FIRST_READ_DAYS) ? addDays(today, -FIRST_READ_DAYS) : oldest;
    const { rows, limited } = await client.daily([...new Set(batch.map(({ zernioId }) => zernioId))], from, today);
    for (const account of batch) {
      const info = connected.get(account.zernioId);
      const days = new Map();
      for (const row of rows) {
        const values = row.accountId === account.zernioId ? metricValues(row.metrics) : {};
        if (Object.keys(values).length) days.set(row.date, { at, ...values });
      }
      // The last count Zernio stored, when the day's own row has none yet.
      if (typeof info.followersCount === "number" && days.get(today)?.followers === undefined) days.set(today, { at, ...days.get(today), followers: info.followersCount });
      if (days.size) await saveDays(ctx, account, "zernio", days, today);
      const stale = info.needsReconnection || info.status === "disconnected";
      results[account.id] = {
        ok: !stale && !limited, source: "zernio",
        ...(stale ? { error: "Zernio has lost access to this account. Reconnect it in Zernio." } : limited ? { error: "Your Zernio plan does not include follower counts." } : {}),
      };
    }
  }
  return results;
}

// One run for one Noyau account. Accounts that already have today's snapshot are left alone unless the user asked.
export async function runSnapshots(ctx, { now = Date.now(), wait = pause } = {}) {
  const status = (await ctx.storage.get(STATUS)) || {};
  const today = dayOf(now);
  const accounts = await allAccounts(ctx);
  const key = await ctx.accountSecrets.get(ZERNIO_KEY);
  const histories = new Map(await Promise.all(accounts.map(async ({ id }) => [id, (await ctx.storage.get(historyKey(id))) || {}])));
  const sourceOf = (account) => (account.zernioId && key ? "zernio" : "web");
  const due = accounts.filter((account) => status.force || !histories.get(account.id)[today]?.[sourceOf(account)]);
  const known = new Set(accounts.map(({ id }) => id));
  const results = Object.fromEntries(Object.entries(status.accounts || {}).filter(([id]) => known.has(id)));
  let error = null;
  await ctx.storage.set(STATUS, { ...status, startedAt: Date.now(), again: false, force: false });
  try {
    const linked = due.filter((account) => sourceOf(account) === "zernio");
    if (linked.length) {
      try { Object.assign(results, await readZernio(ctx, key, linked, { today, at: now, histories, wait })); }
      catch (failure) {
        error = failure.message;
        for (const { id } of linked) results[id] = { ok: false, error: failure.message };
      }
    }
    for (const account of due.filter((item) => sourceOf(item) === "web")) {
      try {
        const { value, approx } = await readPublicFollowers(ctx, account);
        await saveDays(ctx, account, "web", new Map([[today, { at: now, followers: value, ...(approx ? { approx: true } : {}) }]]), today);
        results[account.id] = { ok: true, source: "web" };
      } catch (failure) { results[account.id] = { ok: false, error: failure.message }; }
    }
  } finally {
    const { again = false, force = false, startedAt } = (await ctx.storage.get(STATUS)) || {};
    await ctx.storage.set(STATUS, { finishedAt: now, accounts: results, error, ...(again ? { again, force, startedAt } : {}) });
  }
  if ((await ctx.storage.get(STATUS)).again) await runSnapshots(ctx, { now, wait });
}
