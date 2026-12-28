// Suggestions of the Accounts and Connections pages. Nothing is connected or followed before the person taps.
import { useState } from "react";
import { AgentKeyState, isUnderWay, useAgentKey } from "./agent-key.jsx";
import { noyau, withQuery } from "./bridge.js";
import { at } from "./format.js";
import { usePage } from "./kept.js";
import { NetworkIcon } from "./network-icon.jsx";
import { followHint, followless, keyless, knownAccount, vaultLine, whereKnown } from "./vault-hints.js";
import { Banner, Button } from "./ui.jsx";

const BY_HANDLE = "handle";

const Hint = ({ network, title, about, children }) => <section className="panel" aria-label={title}><div className="row row--wrap">
  <NetworkIcon network={network} size={18} /><div className="row-text"><strong>{title}</strong><span>{about}</span></div><div className="row-actions">{children}</div>
</div></section>;

function VaultKey({ service, project, onConnected, onDismiss }) {
  const { id, name, networks } = service;
  const agent = useAgentKey(id, project, true, onConnected);
  // A key being made from here stays in view; an older Noyau says nothing of the vault.
  if (!agent.stored) return null;
  return <><Hint network={networks[0]} title={vaultLine(name)} about={agent.locked ? "The vault is locked: Noyau asks you to unlock it first." : "Social can use it for this project. You confirm in Noyau, and the key is not shown here."}>
    <Button kind="primary" busy={agent.busy} onClick={agent.start}>Connect {name}</Button>
    <Button kind="ghost" icon="close" label={`Do not suggest the ${name} key again`} onClick={onDismiss} />
  </Hint>{(isUnderWay(agent) || agent.error || agent.setup?.status === "failed") && <section className="panel" aria-label={`${name} key`}><AgentKeyState name={name} agent={agent} /></section>}</>;
}

function KnownAccount({ service, item, project, onFollowed, onDismiss }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { network, handle, links } = item;
  const follow = async () => {
    setBusy(true);
    setError("");
    try { onFollowed((await noyau.post("/accounts", { project, items: [{ network, handle, links: { ...links, ...(service.byHandle ? { [service.connection.id]: BY_HANDLE } : {}) } }] })).accounts); }
    catch (failure) { setError(failure.message); setBusy(false); }
  };
  return <><Hint network={network} title={`Follow ${at(handle)} on ${item.label}?`} about={`${service.name} is connected. This account is ${whereKnown(item)}.`}>
    <Button kind="primary" busy={busy} onClick={follow}>Follow</Button>
    <Button kind="ghost" icon="close" label={`Do not suggest ${at(handle)} again`} onClick={onDismiss} />
  </Hint>{error && <Banner>{error}</Banner>}</>;
}

// Its own part, so that the project is searched only when there is an account to look for.
function KnownAccounts({ services, project, onFollowed, onDismiss }) {
  const { data } = usePage(`proposals/${project}`, async (show) => { show(await noyau.get(withQuery("/proposals", { project }))); });
  return services.map((service) => {
    const item = knownAccount(service, data?.proposals || []);
    return item && <KnownAccount key={service.id} service={service} item={item} project={project} onFollowed={onFollowed} onDismiss={() => onDismiss(followHint(service))} />;
  });
}

// services and accounts: null until they are read. onConnected: read the services again. onFollowed(accounts).
export function VaultKeys({ project, services, accounts, isSearching = false, onConnected, onFollowed }) {
  const { data, setData } = usePage(`vault-hints/${project}`, async (show) => { show(await noyau.get(withQuery("/vault-hints", { project }))); });
  if (!data || !services || !accounts) return null;
  const { dismissed } = data;
  const dismiss = (hint) => { setData({ dismissed: [...dismissed, hint] }); noyau.put("/vault-hints", { project, hint }).then(setData, () => setData({ dismissed })); };
  const toFollow = isSearching ? [] : followless(services, accounts, dismissed);
  return <>
    {keyless(services, dismissed).map((service) => <VaultKey key={service.id} service={service} project={project} onConnected={onConnected} onDismiss={() => dismiss(service.id)} />)}
    {toFollow.length > 0 && <KnownAccounts services={toFollow} project={project} onFollowed={onFollowed} onDismiss={dismiss} />}
  </>;
}
