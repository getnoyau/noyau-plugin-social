// What to suggest on the Accounts and Connections pages: a key that is already in the project's vault, then the account it is for.
export const followHint = (service) => `${service.id}/follow`;
export const vaultLine = (name) => `${/^(?:[AEIO]|X\b)/.test(name) ? "An" : "A"} ${name} key is in this project's vault`;

// The services whose key may be in the vault: Noyau is asked for each of them.
export const keyless = (services, dismissed) => services.filter(({ id, creates, connected }) => creates && !connected && !dismissed.includes(id));

// A connected service of one network, where the project follows nobody yet. One of several networks gives its own accounts.
export const followless = (services, accounts, dismissed) => services.filter((service) => service.creates && service.connected && service.networks.length === 1
  && !dismissed.includes(followHint(service)) && !accounts.some(({ network }) => network === service.networks[0]));

// The project's own account of that network, from the surest source: the one it comments with, its agents' file, its folder.
// One that only a service knows may belong to another project.
export function knownAccount(service, proposals) {
  const own = proposals.filter(({ network, comments, agents, files }) => network === service.networks[0] && (comments || agents || files));
  return own.find(({ comments }) => comments) || own.find(({ agents }) => agents) || own.sort((a, b) => b.files - a.files)[0] || null;
}

export const whereKnown = ({ comments, agents, file }) => (comments ? "used for this project's comments" : agents ? "from your agents" : `found in ${file}`);
