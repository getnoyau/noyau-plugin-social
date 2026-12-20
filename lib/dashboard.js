// What the Overview page shows for one project: totals, cards, chart points and the state of the last update.
import { addedByAgents, historyKey, listAccounts } from "./accounts.js";
import { AGENTS, AGENTS_LABEL, agentsState } from "./agents.js";
import { NETWORKS, NETWORK_IDS } from "./networks.js";
import { dayOf, series, snapshots, summary } from "./stats.js";
import { connectedIds, isPaid, nameOf } from "./providers/index.js";
import { readStatus } from "./sync.js";

const COMPARE = [7, 30];
const RANGES = [7, 30, 90];
const pick = (value, allowed, fallback) => (allowed.includes(Number(value)) ? Number(value) : fallback);

const sourceName = (source) => ({ web: "Public page", [AGENTS]: AGENTS_LABEL })[source] || nameOf(source);

function card(accounts, { today, compare, all, status }) {
  const figures = summary(accounts, { today, compare });
  const last = accounts.flatMap(({ days }) => days).flatMap((day) => Object.values(day).filter((value) => value.source)).sort((a, b) => b.at - a.at)[0];
  return {
    ...figures,
    share: figures.followers !== null && all ? figures.followers / all : null,
    source: last ? `${sourceName(last.source)}${isPaid(last.source) ? ", billed per read" : ""}` : null, updatedAt: last?.at || null,
    note: accounts.map(({ account }) => status.accounts[account.id]?.note).find(Boolean) || null,
    errors: accounts.flatMap(({ account }) => (status.accounts[account.id]?.error ? [status.accounts[account.id].error] : [])),
  };
}

export async function dashboard(ctx, query, now = Date.now()) {
  const compare = pick(query.compare, COMPARE, 7);
  const range = pick(query.range, RANGES, 30);
  const today = dayOf(now);
  const [accounts, status, connected, agents, fromAgents] = await Promise.all([listAccounts(ctx, query.project), readStatus(ctx, now), connectedIds(ctx), agentsState(ctx, query.project, now), addedByAgents(ctx, query.project)]);
  const loaded = await Promise.all(accounts.map(async (account) => ({ account, days: snapshots(await ctx.storage.get(historyKey(account.id)) || {}, account.prefer.stats) })));
  const present = NETWORK_IDS.filter((id) => accounts.some(({ network }) => network === id));
  const network = present.includes(query.network) ? query.network : null;
  const shown = network ? loaded.filter(({ account }) => account.network === network) : loaded;
  const total = summary(shown, { today, compare });
  // One card per network; a single network shows its accounts.
  const groups = network ? shown.map((item) => [item]) : present.map((id) => loaded.filter(({ account }) => account.network === id));
  return {
    compare, range, network, today,
    networks: present.map((id) => ({ id, label: NETWORKS[id].label })),
    accounts: accounts.length,
    hasData: loaded.some(({ days }) => days.length),
    connected: connected.length > 0,
    agents,
    fromAgents,
    total,
    cards: groups.map((items) => ({
      id: network ? items[0].account.id : items[0].account.network,
      network: items[0].account.network, label: NETWORKS[items[0].account.network].label, handles: items.map(({ account }) => account.handle),
      ...card(items, { today, compare, all: total.followers, status }),
    })),
    series: series(shown, { today, range }),
    sync: { running: status.running, finishedAt: status.finishedAt, error: status.error },
  };
}
