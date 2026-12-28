// What to suggest on the Accounts and Connections pages: a key that is already in the project's vault, then the account it is for.
import { ownAccount } from "../lib/own-pages.js";

export const followHint = (service) => `${service.id}/follow`;
export const vaultLine = (name) => `${/^(?:[AEIO]|X\b)/.test(name) ? "An" : "A"} ${name} key is in this project's vault`;

// The services whose key may be in the vault: Noyau is asked for each of them.
export const keyless = (services, dismissed) => services.filter(({ id, creates, connected }) => creates && !connected && !dismissed.includes(id));

// A connected service of one network, where the project follows nobody yet. One of several networks gives its own accounts.
export const followless = (services, accounts, dismissed) => services.filter((service) => service.creates && service.connected && service.networks.length === 1
  && !dismissed.includes(followHint(service)) && !accounts.some(({ network }) => network === service.networks[0]));

export const knownAccount = (service, proposals) => ownAccount(service.networks[0], proposals);

export const whereKnown = ({ comments, agents, file }) => (comments ? "used for this project's comments" : agents ? "from your agents" : `found in ${file}`);
