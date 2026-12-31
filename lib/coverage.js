// Accounts whose figures are read without any service: from the file of the project's agents, or from their public page.
import { byNetwork, historyKey, listAccounts } from "./accounts.js";
import { AGENTS, FRESH_DAYS, agentsState } from "./agents.js";
import { MANUAL } from "./manual.js";
import { NETWORKS, byHand } from "./networks.js";
import { addDays, dayOf } from "./stats.js";
import { readStatus } from "./sync.js";

export async function coverage(ctx, project, now = Date.now()) {
  const [accounts, agents, status] = await Promise.all([listAccounts(ctx, project), agentsState(ctx, project, now), readStatus(ctx, now)]);
  const fresh = addDays(dayOf(now), -FRESH_DAYS);
  const read = await Promise.all(accounts.map(async ({ id, network, handle }) => {
    const history = (await ctx.storage.get(historyKey(id))) || {};
    const last = (source) => Object.keys(history).filter((date) => history[date][source]).sort().at(-1) || null;
    const [file, page] = [agents ? last(AGENTS) : null, last("web")];
    const by = file >= fresh && file ? AGENTS : page && (page >= fresh || status.accounts[id]?.source === "web") ? "page" : file ? AGENTS : null;
    const entered = byHand(network) && !by ? last(MANUAL) : null;
    return { id, network, label: NETWORKS[network].label, handle, by: entered ? MANUAL : by, date: entered || (by === "page" ? page : file) };
  }));
  // A network is covered when none of its accounts waits for a service.
  const networks = [...new Set(accounts.map(({ network }) => network))].filter((network) => read.every((account) => account.network !== network || account.by)).map((id) => ({ id, label: NETWORKS[id].label }));
  return { agents, accounts: byNetwork(read.filter(({ by }) => by)), networks };
}
