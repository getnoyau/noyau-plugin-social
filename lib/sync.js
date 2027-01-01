// Daily snapshots: one per account and per day, from the service that serves the account, the file of the project's agents, or its public profile page.
import { NEEDS_SERVICE, NO_FOLLOWERS, stateOf } from "./account-state.js";
import { allAccounts, allProjects, anyToLink, askedAs, historyKey, linkAccounts, matchesOf, totalsKey } from "./accounts.js";
import { AGENTS, isFresh, keepState, readFile } from "./agents.js";
import { allConnected, clientOf, connectedIds, renewKeys } from "./connections.js";
import { gainsOf, nextTotals } from "./gains.js";
import { readPaid } from "./paid.js";
import { exclusive } from "./queue.js";
import { MANUAL } from "./manual.js";
import { byHand } from "./networks.js";
import { readPublicFollowers } from "./public-page.js";
import { givesFollowers, isByHandle, isPaid, nameOf, networksOf, serving } from "./providers/index.js";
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
  return { finishedAt: status.finishedAt || null, accounts: status.accounts || {}, errors: status.errors || {}, running: Boolean(status.startedAt) && now - status.startedAt < RUN_MAX_MS };
}

// Starts a run now. `force` reads every account again, even if today's snapshot exists.
// A run already in progress sees `again` when it ends and starts over, so a new account never waits for the next one.
export async function requestRun(ctx, { force = false } = {}) {
  const status = (await ctx.storage.get(STATUS)) || {};
  await ctx.storage.set(STATUS, { ...status, startedAt: Date.now(), again: true, force: force || status.force === true });
  await ctx.schedules.run("snapshots");
}

// `whole`: each day given replaces what this source said of that day.
const saveDays = (ctx, account, source, days, today, { whole = false } = {}) => exclusive(`history/${ctx.profile?.id}/${account.id}`, async () => {
  // Removed while the figures were being read: keep nothing.
  if (!(await allAccounts(ctx)).some(({ id }) => id === account.id)) return;
  const history = (await ctx.storage.get(historyKey(account.id))) || {};
  for (const [date, values] of days) history[date] = { ...history[date], [source]: { ...(whole ? {} : history[date]?.[source]), ...values } };
  const oldest = addDays(today, -KEPT_DAYS);
  await ctx.storage.set(historyKey(account.id), Object.fromEntries(Object.entries(history).filter(([date]) => date >= oldest)));
});

// The figures of the day, from the running totals of the posts read at `at`.
async function dayGains(ctx, account, service, posts, at) {
  const saved = (await ctx.storage.get(totalsKey(account.id))) || {};
  const next = nextTotals(saved[service], posts, at);
  if ((await allAccounts(ctx)).some(({ id }) => id === account.id)) await ctx.storage.set(totalsKey(account.id), { ...saved, [service]: next });
  return gainsOf(next.base, posts);
}

async function readService(ctx, { id: service, client, offered }, accounts, { today, at, histories }) {
  const linkOf = (account) => askedAs(service, account);
  const connected = new Map((await offered()).map((item) => [item.id, item]));
  // Accounts the service did not answer for just now: their own failure is said, not that they are lost.
  const away = (await client.away?.()) || [];
  const results = {};
  const readable = accounts.filter((account) => {
    if (isByHandle(service) || connected.has(linkOf(account)) || away.includes(linkOf(account))) return true;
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
    const asked = [...new Set(batch.map(linkOf))];
    const { rows, limited, totals = {}, partial = [], errors = {}, lacking = {}, at: readAt = {} } = await (isPaid(service) ? readPaid(ctx, { id: service, client }, asked, { today, now: at }) : client.stats(asked, from, today));
    for (const account of batch) {
      const info = connected.get(linkOf(account)) || {};
      const time = readAt[linkOf(account)] || at;
      const days = new Map();
      for (const row of rows) {
        const { account: link, date, ...values } = row;
        if (link === linkOf(account) && Object.keys(values).length) days.set(date, { ...days.get(date), at: time, ...values });
      }
      // The last count the service stored, when the day's own row has none yet.
      if (typeof info.followers === "number" && days.get(today)?.followers === undefined) days.set(today, { at, ...days.get(today), followers: info.followers });
      if (totals[linkOf(account)]) {
        const gains = await dayGains(ctx, account, service, totals[linkOf(account)], time);
        if (Object.keys(gains).length) days.set(dayOf(time), { ...days.get(dayOf(time)), at: time, ...gains });
      }
      if (days.size) await saveDays(ctx, account, service, days, today);
      const failure = errors[linkOf(account)];
      if (failure) { results[account.id] = { ok: false, source: service, error: failure.message }; continue; }
      results[account.id] = {
        ok: !info.lost && !limited, source: service, ...(partial.includes(linkOf(account)) ? { partial: true } : {}), ...(lacking[linkOf(account)] ? { lacking: lacking[linkOf(account)] } : {}),
        ...(info.lost ? { error: `${nameOf(service)} has lost access to this account. Reconnect it in ${nameOf(service)}.` } : limited ? { error: `Your ${nameOf(service)} plan does not include follower counts.` } : {}),
      };
    }
  }
  return results;
}

// A connection during one run: its accounts are asked once, and only if needed.
async function openService(ctx, id, wait) {
  const client = await clientOf(ctx, id, { wait });
  let asked;
  return { id, client, offered: () => (asked ||= client.accounts()) };
}

// Accounts that a service has gained since they were added to a project. A service that fails says so in the run itself.
async function linkNew(ctx, services, usedBy) {
  const accounts = await allAccounts(ctx);
  const ready = [];
  for (const { id, offered } of services) {
    if (!anyToLink(accounts.filter((account) => usedBy(account).includes(id)), id)) continue;
    try { ready.push({ id, accounts: await offered() }); } catch { /* told by the run */ }
  }
  return ready.length && await linkAccounts(ctx, ready) ? allAccounts(ctx) : accounts;
}

// The files of the agents, one per project: every day they hold goes in the history. Gives the days of each account found there.
async function importAgents(ctx, today, now) {
  const found = new Map();
  for (const { project, accounts } of await allProjects(ctx)) {
    if (!accounts.length) continue;
    const file = await readFile(ctx, project, now);
    await keepState(ctx, project, file);
    for (const account of file ? accounts : []) {
      const days = new Map(matchesOf(account, file.accounts).flatMap((item) => [...item.days]).map(([date, values]) => [date, { at: file.updatedAt, ...values }]));
      if (!days.size) continue;
      await saveDays(ctx, account, AGENTS, days, today, { whole: true });
      found.set(account.id, days);
    }
  }
  return found;
}

// Not an error: the site keeps its figures for connected services. Says which step is missing.
async function missingService(account, services) {
  const known = [];
  for (const { id, offered } of services) if (networksOf(id).includes(account.network)) known.push({ id, accounts: await offered() });
  return { ok: false, ...stateOf(account, known) };
}

// One run for one Noyau account. Accounts that already have today's snapshot are left alone unless the user asked.
export async function runSnapshots(ctx, { now = Date.now(), wait = pause } = {}) {
  const status = (await ctx.storage.get(STATUS)) || {};
  const today = dayOf(now);
  await ctx.storage.set(STATUS, { ...status, startedAt: Date.now(), again: false, force: false });
  await renewKeys(ctx, now);
  // An account is only ever read through the connections of its own project.
  const uses = new Map(await Promise.all((await allProjects(ctx)).map(async ({ project }) => [project, await connectedIds(ctx, project)])));
  const usedBy = ({ project }) => uses.get(project) || [];
  const services = await Promise.all((await allConnected(ctx)).filter((id) => [...uses.values()].some((ids) => ids.includes(id))).map((id) => openService(ctx, id, wait)));
  const accounts = await linkNew(ctx, services, usedBy);
  const agents = await importAgents(ctx, today, now);
  const histories = new Map(await Promise.all(accounts.map(async ({ id }) => [id, (await ctx.storage.get(historyKey(id))) || {}])));
  const sourceOf = (account) => serving(account, "stats", usedBy(account)) || "web";
  // Served, but by a service that knows no followers: those come from the agents' file or the public page.
  const countless = (account) => sourceOf(account) !== "web" && !givesFollowers(sourceOf(account));
  const followedByAgents = (account) => agents.has(account.id) && isFresh(agents.get(account.id), today);
  const readsPage = (account) => (sourceOf(account) === "web" || countless(account)) && !followedByAgents(account) && !byHand(account.network);
  const due = accounts.filter((account) => { const day = histories.get(account.id)[today]; return status.force || !day?.[sourceOf(account)] || (readsPage(account) && !day.web); });
  const known = new Set(accounts.map(({ id }) => id));
  const results = Object.fromEntries(Object.entries(status.accounts || {}).filter(([id]) => known.has(id)));
  // What went wrong, for each project concerned.
  const errors = {};
  const fromAgents = { ok: true, source: AGENTS };
  for (const account of accounts) if (sourceOf(account) === "web" && followedByAgents(account)) results[account.id] = fromAgents;
  // A network nothing may read: what the person or the agents gave, or a plain state that says so.
  for (const account of accounts.filter(({ network }) => byHand(network))) {
    const entered = Object.values(histories.get(account.id)).some((day) => day[MANUAL]);
    results[account.id] = agents.has(account.id) ? fromAgents : entered ? { ok: true, source: MANUAL } : { ok: false, code: "by-hand", note: byHand(account.network) };
  }
  try {
    for (const service of services) {
      const linked = due.filter((account) => sourceOf(account) === service.id);
      if (!linked.length) continue;
      try { Object.assign(results, await readService(ctx, service, linked, { today, at: now, histories })); }
      catch (failure) {
        for (const { id, project } of linked) { results[id] = { ok: false, error: failure.message }; errors[project] = failure.message; }
      }
    }
    for (const account of due.filter(readsPage)) {
      try {
        const { value, approx } = await readPublicFollowers(ctx, account);
        await saveDays(ctx, account, "web", new Map([[today, { at: now, followers: value, ...(approx ? { approx: true } : {}) }]]), today);
        if (!countless(account)) results[account.id] = { ok: true, source: "web" };
      } catch (failure) {
        if (countless(account)) { if (results[account.id]?.ok && !agents.has(account.id)) results[account.id] = { ...results[account.id], code: NO_FOLLOWERS, note: `${nameOf(sourceOf(account))} does not give the number of followers` }; }
        else if (agents.has(account.id)) results[account.id] = fromAgents;
        else results[account.id] = failure.code === NEEDS_SERVICE
          ? await missingService(account, services.filter(({ id }) => usedBy(account).includes(id))).catch((down) => { errors[account.project] = down.message; return { ok: false, error: down.message }; })
          : { ok: false, error: failure.message };
      }
    }
  } finally {
    const { again = false, force = false, startedAt } = (await ctx.storage.get(STATUS)) || {};
    await ctx.storage.set(STATUS, { finishedAt: now, accounts: results, errors, ...(again ? { again, force, startedAt } : {}) });
  }
  if ((await ctx.storage.get(STATUS)).again) await runSnapshots(ctx, { now, wait });
}
