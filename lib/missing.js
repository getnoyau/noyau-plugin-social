// Why no connected service reads the posts of an account, as one sentence with the step to take.
import { NETWORKS, atHandle } from "./networks.js";
import { PROVIDERS, nameOf, serviceOf } from "./providers/index.js";

const names = (items) => new Intl.ListFormat("en", { type: "disjunction" }).format(items);

// `ability`: "insights" for the figures of each post, "posts" for the grid of a profile. `action` names the page to open.
export function missingOf(account, ability, connected) {
  const label = `${NETWORKS[account.network].label} ${atHandle(account.handle)}`;
  const able = PROVIDERS.filter(({ can, networks }) => can.includes(ability) && networks.includes(account.network));
  if (!able.length) return { text: `No service Social works with gives the posts of ${NETWORKS[account.network].label} accounts.`, action: null };
  const ready = connected.filter((id) => able.some((provider) => provider.id === serviceOf(id)));
  if (ready.length) {
    const service = names([...new Set(ready.map(nameOf))]);
    return { text: `${label} is not linked to ${service}. Link it in Accounts, after adding it in ${service} if it is not there yet.`, action: "accounts" };
  }
  const wanted = names(able.map(({ name }) => name));
  const linked = connected.find((id) => account.links?.[id]);
  return linked
    ? { text: `${nameOf(linked)} gives the totals of ${label}, not its posts. Connect ${wanted} in Connections to get them.`, action: "connections" }
    : { text: `Connect ${wanted} in Connections, then link ${label} in Accounts to get its posts.`, action: "connections" };
}
