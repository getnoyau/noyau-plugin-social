// What the Overview page shows for one project: totals, cards, chart points and the state of the last update.
import { addedByAgents, historyKey, listAccounts } from "./accounts.js";
import { AGENTS, AGENTS_LABEL, agentsState } from "./agents.js";
import { connectedIds } from "./connections.js";
import { MANUAL, MANUAL_LABEL } from "./manual.js";
import { NETWORKS, NETWORK_IDS, atHandle } from "./networks.js";
import { dayOf, firstFollowers, followersAt, lastReading, periodOf, series, snapshots, summary } from "./stats.js";
import { isPaid, nameOf, serving } from "./providers/index.js";
import { readStatus } from "./sync.js";

const COMPARE = [7, 30];
const RANGES = [7, 30, 90];
const pick = (value, allowed, fallback) => (allowed.includes(Number(value)) ? Number(value) : fallback);

const sourceName = (source) => ({ web: "Public page", [AGENTS]: AGENTS_LABEL, [MANUAL]: MANUAL_LABEL })[source] || nameOf(source);

function card(accounts, { today, compare, at, all, status }) {
  const figures = summary(accounts, { today, compare, at });
  // Which account an error is about, when the card holds several.
  const told = (account, error) => (accounts.length > 1 ? `${atHandle(account.handle)}: ${error}` : error);
  const lasts = accounts.map(({ days }) => [days].flat().flatMap((day) => Object.values(day).filter((value) => value.source)).sort((a, b) => b.at - a.at)[0]).filter(Boolean);
  const sources = [...new Set(lasts.map(({ source }) => source))].map((source) => `${sourceName(source)}${isPaid(source) ? ", billed per read" : ""}`);
  return {
    ...figures,
    share: figures.followers !== null && all ? figures.followers / all : null,
    source: sources.join(" and ") || null, updatedAt: Math.max(0, ...lasts.map(({ at }) => at)) || null,
    note: accounts.map(({ account }) => status.accounts[account.id]?.note).find(Boolean) || null,
    errors: accounts.flatMap(({ account }) => (status.accounts[account.id]?.error ? [told(account, status.accounts[account.id].error)] : [])),
    accounts: accounts.map(({ account, days }) => { const last = followersAt(days, today); return { id: account.id, handle: account.handle, followers: last?.value ?? null, approx: Boolean(last?.approx) }; }),
  };
}

export async function dashboard(ctx, query, now = Date.now()) {
  const compare = pick(query.compare, COMPARE, 7);
  const range = pick(query.range, RANGES, 30);
  const today = dayOf(now);
  const [accounts, status, connected, agents, fromAgents] = await Promise.all([listAccounts(ctx, query.project), readStatus(ctx, now), connectedIds(ctx, query.project), agentsState(ctx, query.project, now), addedByAgents(ctx, query.project)]);
  const loaded = await Promise.all(accounts.map(async (account) => ({ account, days: snapshots(await ctx.storage.get(historyKey(account.id)) || {}, serving(account, "stats", connected) || account.prefer.stats) })));
  const present = NETWORK_IDS.filter((id) => accounts.some(({ network }) => network === id));
  // The filter is a network, or one account.
  const network = present.includes(query.network) || accounts.some(({ id }) => id === query.network) ? query.network : null;
  const shown = network ? loaded.filter(({ account }) => account.network === network || account.id === network) : loaded;
  const at = lastReading(shown, today);
  const total = summary(shown, { today, compare, at });
  const points = series(shown, { today, range });
  // One card per network; a filter shows its accounts.
  const groups = network ? shown.map((item) => [item]) : present.map((id) => loaded.filter(({ account }) => account.network === id));
  return {
    compare, range, network, today,
    networks: present.map((id) => ({ id, label: NETWORKS[id].label })),
    accounts: accounts.length,
    choices: accounts.map(({ id, network: own, handle }) => ({ id, network: own, label: NETWORKS[own].label, handle })),
    hasData: loaded.some(({ days }) => days.length),
    connected: connected.length > 0,
    agents,
    fromAgents,
    total,
    cards: groups.map((items) => ({
      id: network ? items[0].account.id : items[0].account.network,
      network: items[0].account.network, label: NETWORKS[items[0].account.network].label, handles: items.map(({ account }) => account.handle),
      ...card(items, { today, compare, at, all: total.followers, status }),
    })),
    series: points,
    // Every figure of each account over the period, with who gave them.
    rows: shown.map(({ account, days }) => { const { sources, ...figures } = periodOf(days, { today, range }); return { id: account.id, network: account.network, label: NETWORKS[account.network].label, handle: account.handle, ...figures, sources: sources.map(sourceName) }; }),
    // Accounts first measured during the period: the chart counts their first value on the days before.
    starts: shown.flatMap(({ account, days }) => { const first = firstFollowers(days, today); return first && points.length && first.date > points[0].date ? [{ id: account.id, label: NETWORKS[account.network].label, handle: account.handle, date: first.date }] : []; }).sort((a, b) => a.date.localeCompare(b.date)),
    sync: { running: status.running, finishedAt: status.finishedAt, error: status.errors[query.project] || null },
  };
}
