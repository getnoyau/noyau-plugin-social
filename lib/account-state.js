// Why an account has no figures although nothing failed: shown as a plain state, not as an error.
import { matchesIn } from "./accounts.js";
import { nameOf, networksOf, providerOf } from "./providers/index.js";

export const NEEDS_SERVICE = "needs-service";
// Served by a service that has other figures, but nothing counts its followers.
export const NO_FOLLOWERS = "no-followers";

// `services`: the connected ones, as { id, accounts }.
export function stateOf(account, services) {
  const states = services.filter(({ id }) => providerOf(id).can.includes("stats") && networksOf(id).includes(account.network)).map(({ id, accounts }) => {
    const found = matchesIn(id, account, accounts).length;
    // Buffer gives some channels without their address, or a YouTube one by its id alone: only the person knows whether it is this account.
    const unsure = accounts.some((item) => item.network === account.network && (item.unknown || (id.split(".")[0] === "buffer" && item.handle.startsWith("channel/") && !account.handle.startsWith("channel/"))));
    if (!found && unsure && !account.unlinked?.includes(id)) return { order: 0, code: "unsure", note: `${nameOf(id)} has an account without a handle: choose it with Edit if it is this one` };
    if (!found) return { order: 2, code: "not-held", note: providerOf(id).missing || `${nameOf(id)} does not have this account` };
    if (account.unlinked?.includes(id)) return { order: 1, code: "unlinked", note: `Not linked to ${nameOf(id)}` };
    return { order: 0, code: "several", note: `Several matches in ${nameOf(id)}: choose one` };
  });
  const { code, note } = states.sort((a, b) => a.order - b.order)[0] || { code: NEEDS_SERVICE, note: "Needs a connected service" };
  return { code, note };
}
