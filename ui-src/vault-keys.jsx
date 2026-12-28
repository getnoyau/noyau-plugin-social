// Suggestions of the Accounts and Connections pages. Nothing is connected or followed before the person taps.
import { useEffect, useRef, useState } from "react";
import { AgentKeyState, isUnderWay, useAgentKey } from "./agent-key.jsx";
import { noyau, withQuery } from "./bridge.js";
import { at } from "./format.js";
import { usePage } from "./kept.js";
import { NetworkIcon } from "./network-icon.jsx";
import { followHint, followless, keyless, knownAccount, nounOf, vaultLine, whereKnown } from "./vault-hints.js";
import { Banner, Button, Field } from "./ui.jsx";

const BY_HANDLE = "handle";
const KEYS_POLL_MS = 5000;

// state: what is under way or went wrong, under the line it is about.
const Hint = ({ network, title, about, state, inside = false, children }) => <section className={inside ? "ask" : "panel"} aria-label={title}><div className="row row--wrap">
  <NetworkIcon network={network} size={18} /><div className="row-text"><strong>{title}</strong><span>{about}</span></div>{children && <div className="row-actions">{children}</div>}
</div>{state}</section>;

function VaultKey({ service, project, onConnected, onDismiss }) {
  const { id, name, networks } = service;
  const agent = useAgentKey(id, project, true, onConnected);
  // A key being made from here stays in view; an older Noyau says nothing of the vault.
  if (!agent.stored) return null;
  return <Hint network={networks[0]} title={vaultLine(name)} about={agent.locked ? "The vault is locked: Noyau asks you to unlock it first." : "Social can use it for this project. You confirm in Noyau, and the key is not shown here."} state={<AgentKeyState name={name} agent={agent} />}>
    {!isUnderWay(agent) && <Button kind="primary" busy={agent.busy} onClick={agent.start}>Connect {name}</Button>}
    <Button kind="ghost" icon="close" label={`Do not suggest the ${name} key again`} onClick={onDismiss} />
  </Hint>;
}

const follow = async (project, service, { network, handle, links = {} }) => (await noyau.post("/accounts", { project, items: [{ network, handle, links: { ...links, ...(service.byHandle ? { [service.connection.id]: BY_HANDLE } : {}) } }] })).accounts;

const PutAside = ({ service, onDismiss }) => <Button kind="ghost" icon="close" label={`Do not suggest a ${service.name} ${nounOf(service.networks[0])} again`} onClick={onDismiss} />;

function KnownAccount({ service, item, project, onFollowed, onDismiss }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const add = async () => {
    setBusy(true);
    setError("");
    try { onFollowed(await follow(project, service, item)); }
    catch (failure) { setError(failure.message); setBusy(false); }
  };
  return <Hint network={item.network} title={`${service.name} is connected`} about={`${at(item.handle)} is ${whereKnown(item)}.`} state={error && <div className="panel-body"><Banner>{error}</Banner></div>}>
    <Button kind="primary" busy={busy} onClick={add}>Add {at(item.handle)}</Button>
    <PutAside service={service} onDismiss={onDismiss} />
  </Hint>;
}

// Nothing says which account is the project's: it is asked right there. Also at the top of Find accounts, which is the panel already.
export function AskAccount({ service, project, inside = false, onFollowed, onDismiss }) {
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [network] = service.networks;
  const noun = nounOf(network);
  const add = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try { onFollowed(await follow(project, service, { network, handle })); }
    catch (failure) { setError(failure.message); setBusy(false); }
  };
  return <Hint inside={inside} network={network} title={`${service.name} is connected`} about={`Which ${noun} belongs to this project?`} state={<form className="form form--ask" onSubmit={add} aria-label={`${service.name} ${noun}`} noValidate>
    <Field label="Handle or profile link" error={error}>{(props) => <input {...props} type="text" value={handle} onChange={(event) => setHandle(event.target.value)} placeholder="@atlas" autoCapitalize="none" autoCorrect="off" spellCheck="false" />}</Field>
    <Button kind="primary" type="submit" busy={busy}>Add {noun}</Button>
  </form>}>{onDismiss && <PutAside service={service} onDismiss={onDismiss} />}</Hint>;
}

// Its own part, so that the project is searched only when there is an account to look for.
function KnownAccounts({ services, project, onFollowed, onDismiss }) {
  const { data, error } = useProposals(project);
  return services.map((service) => {
    const item = knownAccount(service, data?.proposals || []);
    const about = { service, project, onFollowed, onDismiss: () => onDismiss(followHint(service)) };
    if (item) return <KnownAccount key={service.id} {...about} item={item} />;
    if (!service.byHandle) return null;
    if (data || error) return <AskAccount key={service.id} {...about} />;
    return <Hint key={service.id} network={service.networks[0]} title={`${service.name} is connected`} about={`Looking for this project's ${nounOf(service.networks[0])}…`} />;
  });
}

// What Find accounts and the suggestions show: read again when an action made the last answer wrong.
export function useProposals(project) {
  const page = usePage(`proposals/${project}`, async (show) => { show(await noyau.get(withQuery("/proposals", { project }))); });
  const { data, busy, error, load } = page;
  useEffect(() => { if (!data && !busy && !error) load(); }, [data, busy, error, load]);
  return page;
}

// A key can be saved while this page is open: by Noyau, for an agent the person allowed. Told once for each change.
function useNewKeys(project, services, onConnected) {
  const shown = services && services.filter(({ connected }) => connected).map(({ connection }) => connection.id).sort().join();
  const latest = useRef();
  latest.current = { shown, onConnected };
  useEffect(() => {
    let active = true;
    let timer;
    let told = null;
    const ask = async () => {
      if (document.visibilityState === "visible" && latest.current.shown !== null) {
        const before = latest.current.shown;
        const reply = await noyau.get(withQuery("/connected", { project })).catch(() => null);
        const now = reply && [...reply.connected].sort().join();
        // An answer asked before the page itself changed a key says nothing.
        if (active && reply && before === latest.current.shown) {
          if (now === before) told = null;
          else if (now !== told) { told = now; latest.current.onConnected(); }
        }
      }
      if (active) timer = setTimeout(ask, KEYS_POLL_MS);
    };
    timer = setTimeout(ask, KEYS_POLL_MS);
    return () => { active = false; clearTimeout(timer); };
  }, [project]);
}

// services and accounts: null until they are read. onConnected: read the services again. onFollowed(accounts).
export function VaultKeys({ project, services, accounts, isSearching = false, onConnected, onFollowed }) {
  const { data, setData } = usePage(`vault-hints/${project}`, async (show) => { show(await noyau.get(withQuery("/vault-hints", { project }))); });
  useNewKeys(project, services, onConnected);
  if (!data || !services || !accounts) return null;
  const { dismissed } = data;
  const dismiss = (hint) => { setData({ dismissed: [...dismissed, hint] }); noyau.put("/vault-hints", { project, hint }).then(setData, () => setData({ dismissed })); };
  const toFollow = isSearching ? [] : followless(services, accounts, dismissed);
  return <>
    {keyless(services, dismissed).map((service) => <VaultKey key={service.id} service={service} project={project} onConnected={onConnected} onDismiss={() => dismiss(service.id)} />)}
    {toFollow.length > 0 && <KnownAccounts services={toFollow} project={project} onFollowed={onFollowed} onDismiss={dismiss} />}
  </>;
}
