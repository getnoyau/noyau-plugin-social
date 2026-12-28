// What to suggest on the Accounts and Connections pages: a key that is already in the project's vault, then the account it is for.
import { ownAccount } from "../lib/own-pages.js";

export const followHint = (service) => `${service.id}/follow`;
export const vaultLine = (name) => `${/^(?:[AEIO]|X\b)/.test(name) ? "An" : "A"} ${name} key is in this project's vault`;

// The services whose key may be in the vault: Noyau is asked for each of them.
export const keyless = (services, dismissed) => services.filter(({ id, creates, connected }) => creates && !connected && !dismissed.includes(id));

// The connected services of one network where the project follows nobody yet, one for each network. One of several networks gives its own accounts.
const unfollowed = (services, accounts) => services.filter(({ connected, networks }, index) => connected && networks.length === 1 && !accounts.some(({ network }) => network === networks[0])
  && !services.slice(0, index).some((other) => other.connected && other.networks.length === 1 && other.networks[0] === networks[0]));
export const followless = (services, accounts, dismissed) => unfollowed(services, accounts).filter((service) => (service.creates || service.byHandle) && !dismissed.includes(followHint(service)));

// A key that reads any account by its handle, and nothing that says which one is the project's: only the person knows.
export const nameless = (services, accounts, proposals) => unfollowed(services, accounts).filter((service) => service.byHandle && !knownAccount(service, proposals));
export const nounOf = (network) => (network === "youtube" ? "channel" : "account");

export const knownAccount = (service, proposals) => ownAccount(service.networks[0], proposals);

export const whereKnown = ({ comments, playbook, agents, file }) => (comments ? "used for this project's comments" : playbook ? "made by this project's playbook" : agents ? "from your agents" : `found in ${file}`);
