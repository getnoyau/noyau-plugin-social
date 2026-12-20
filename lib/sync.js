// Daily snapshots: one per account and per day, from the service that serves the account, or from its public profile page.
import { allAccounts, historyKey } from "./accounts.js";
import { readPublicFollowers } from "./public-page.js";
import { clientOf, connectedIds, nameOf, serving } from "./providers/index.js";
import { addDays, dayOf } from "./stats.js";

const STATUS = "status";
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

async function readService(ctx, service, accounts, { today, at, histories, wait }) {
  const client = await clientOf(ctx, service, { wait });
  const linkOf = ({ links }) => links[service];
  const connected = new Map((await client.accounts()).map((item) => [item.id, item]));
  const results = {};
  const readable = accounts.filter((account) => {
    if (connected.has(linkOf(account))) return true;
    results[account.id] = { ok: false, error: `This account is no longer connected to ${nameOf(service)}. Connect it again there, or edit it here.` };
    return false;
  });
  for (let index = 0; index < readable.length; index += BATCH) {
    const batch = readable.slice(index, index + BATCH);
    const starts = batch.map(({ id }) => {
      const last = Object.keys(histories.get(id)).filter((date) => histories.get(id)[date][service]).sort().at(-1);
      return last ? addDays(last, -REVISED_DAYS) : addDays(today, -FIRST_READ_DAYS);
    });
    const oldest = [...starts, today].sort()[0];
    const from = oldest < addDays(today, -FIRST_READ_DAYS) ? addDays(today, -FIRST_READ_DAYS) : oldest;
    const { rows, limited } = await client.stats([...new Set(batch.map(linkOf))], from, today);
    for (const account of batch) {
      const info = connected.get(linkOf(account));
      const days = new Map();
      for (const row of rows) {
        const { account: link, date, ...values } = row;
        if (link === linkOf(account) && Object.keys(values).length) days.set(date, { at, ...values });
      }
      // The last count the service stored, when the day's own row has none yet.
      if (typeof info.followers === "number" && days.get(today)?.followers === undefined) days.set(today, { at, ...days.get(today), followers: info.followers });
      if (days.size) await saveDays(ctx, account, service, days, today);
      results[account.id] = {
        ok: !info.lost && !limited, source: service,
        ...(info.lost ? { error: `${nameOf(service)} has lost access to this account. Reconnect it in ${nameOf(service)}.` } : limited ? { error: `Your ${nameOf(service)} plan does not include follower counts.` } : {}),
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
  const connected = await connectedIds(ctx);
  const histories = new Map(await Promise.all(accounts.map(async ({ id }) => [id, (await ctx.storage.get(historyKey(id))) || {}])));
  const sourceOf = (account) => serving(account, "stats", connected) || "web";
  const due = accounts.filter((account) => status.force || !histories.get(account.id)[today]?.[sourceOf(account)]);
  const known = new Set(accounts.map(({ id }) => id));
  const results = Object.fromEntries(Object.entries(status.accounts || {}).filter(([id]) => known.has(id)));
  let error = null;
  await ctx.storage.set(STATUS, { ...status, startedAt: Date.now(), again: false, force: false });
  try {
    for (const service of connected) {
      const linked = due.filter((account) => sourceOf(account) === service);
      if (!linked.length) continue;
      try { Object.assign(results, await readService(ctx, service, linked, { today, at: now, histories, wait })); }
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
