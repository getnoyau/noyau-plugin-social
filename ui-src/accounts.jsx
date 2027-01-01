import { useEffect, useRef, useState } from "react";
import { AgentsNotice } from "./agents-notice.jsx";
import { AgentInstructions } from "./agent-instructions.jsx";
import { linkToCheck } from "../lib/link-check.js";
import { readsFigures } from "./abilities.js";
import { noyau, withQuery } from "./bridge.js";
import { readAccounts, readServices } from "./connections.jsx";
import { ago, at, plural, shortDate } from "./format.js";
import { forget, usePage } from "./kept.js";
import { NetworkIcon } from "./network-icon.jsx";
import { Banner, Button, Empty, Field, Skeleton } from "./ui.jsx";
import { nameless } from "./vault-hints.js";
import { AskAccount, VaultKeys, useProposals } from "./vault-keys.jsx";

const keyOf = ({ network, handle }) => `${network}/${handle}`;

// The link to a service that knows accounts by their handle alone, as in lib/providers.
const BY_HANDLE = "handle";
// Pages that only ask for accounts as long as there are none.
const NEED_ACCOUNTS = ["dashboard", "calendar", "profiles", "audit"];
// The link of an account names the connection this project uses, not only its service.
const linkIn = (links, service) => links[service.connection?.id];
const USES = { stats: "Figures from", publish: "Publish with" };

function AccountForm({ project, account, networks, services, agents, onSaved, onCancel }) {
  const [network, setNetwork] = useState(account?.network || networks[0].id);
  const [handle, setHandle] = useState(account?.handle || "");
  const [links, setLinks] = useState(account?.links || {});
  const [prefer, setPrefer] = useState(account?.prefer || {});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const usable = services.filter((service) => service.connected && service.networks.includes(network));
  const optionsOf = (service) => (service.byHandle ? [{ id: BY_HANDLE, handle: "" }] : service.accounts.filter((item) => item.network === network));
  const link = (service, id) => {
    setLinks((before) => ({ ...before, [service.connection.id]: id || null }));
    const chosen = optionsOf(service).find((item) => item.id === id);
    if (chosen?.handle && !chosen.unknown && !handle.trim()) setHandle(chosen.handle);
  };
  // Asked only when two connected services can do the same work for this account. The first is the one used without a choice: lib/publishing.js.
  const choices = Object.entries(USES).map(([use, label]) => ({ use, label, able: usable.filter((service) => linkIn(links, service) && service.can.includes(use)).sort((a, b) => (use === "publish" ? Number(a.holds) - Number(b.holds) : 0)) })).filter(({ able }) => able.length > 1);
  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    const values = { network, handle, links, prefer };
    try { onSaved((account ? await noyau.patch(`/accounts/${account.id}`, { project, ...values }) : await noyau.post("/accounts", { project, items: [values] })).accounts); }
    catch (failure) { setError(failure.message); setSaving(false); }
  };
  return <form className="panel form" onSubmit={save} aria-label={account ? "Edit account" : "Add account"} noValidate>
    <h2>{account ? "Edit account" : "Add account"}</h2>
    <div className="form-grid">
      <Field label="Network">{(props) => <select {...props} value={network} onChange={(event) => { setNetwork(event.target.value); setLinks({}); setPrefer({}); }}>{networks.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}</select>}</Field>
      <Field label="Handle or profile link" error={error}>{(props) => <input {...props} type="text" value={handle} onChange={(event) => setHandle(event.target.value)} placeholder="@atlas" autoCapitalize="none" autoCorrect="off" spellCheck="false" />}</Field>
      {usable.map((service) => { const options = optionsOf(service); return <Field key={service.id} label={`${service.name} account`} hint={options.length ? undefined : `No account of this network in ${service.name}`}>{(props) => <select {...props} value={linkIn(links, service) || ""} onChange={(event) => link(service, event.target.value)} disabled={!options.length}><option value="">Not linked</option>{options.map((item) => <option key={item.id} value={item.id}>{item.unknown ? `${item.name || item.id} (no handle given)` : item.handle ? at(item.handle) : item.name || "Linked by handle"}{item.group ? ` · ${item.group}` : ""}</option>)}</select>}</Field>; })}
      {choices.map(({ use, label, able }) => <Field key={use} label={label}>{(props) => <select {...props} value={able.some(({ id }) => id === prefer[use]) ? prefer[use] : able[0].id} onChange={(event) => setPrefer((before) => ({ ...before, [use]: event.target.value }))}>{able.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>}</Field>)}
    </div>
    {account?.status?.source === "agents" && agents?.source && <p className="note">Figures written by {agents.source}.</p>}
    {!services.some(({ connected }) => connected) && <p className="note">Connect a service in Connections to read every figure and schedule posts for this account.</p>}
    <div className="form-actions"><Button onClick={onCancel}>Cancel</Button><Button kind="primary" type="submit" busy={saving}>{account ? "Save changes" : "Add account"}</Button></div>
  </form>;
}

// Typed by the person, a day at a time, for a network nothing may read. The names are those the network uses.
const TYPED = [["followers", "Followers"], ["views", "Views that day"], ["likes", "Upvotes that day"], ["comments", "Comments that day"]];

function FiguresForm({ project, account, onSaved, onCancel }) {
  // Days are counted in UTC, as everywhere in the figures. The browser's own picker does not follow Noyau's theme: a list is enough for 30 days.
  const days = Array.from({ length: 31 }, (_, back) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10));
  const [today] = days;
  const dayText = (day, back) => `${back < 2 ? `${["Today", "Yesterday"][back]}, ` : ""}${shortDate(day)}${account.entered?.[day] ? " (entered)" : ""}`;
  const textOf = (date) => Object.fromEntries(TYPED.map(([name]) => [name, String(account.entered?.[date]?.[name] ?? "")]));
  const [date, setDate] = useState(today);
  const [values, setValues] = useState(textOf(today));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const before = Boolean(account.entered?.[date]);
  const isEmpty = TYPED.every(([name]) => !values[name].trim());
  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try { onSaved((await noyau.put(`/accounts/${account.id}/figures`, { project, date, ...values })).accounts); }
    catch (failure) { setError(failure.message); setSaving(false); }
  };
  return <form className="panel form" onSubmit={save} aria-label="Enter figures" noValidate>
    <h2>Figures of {at(account.handle)} on {account.label}</h2>
    <p className="note">{account.byHand}. Copy what you see on your own profile, and leave empty what you do not know.</p>
    {error && <Banner>{error}</Banner>}
    <div className="form-grid">
      <Field label="Day" hint={before ? "Already entered: saving replaces it" : undefined}>{(props) => <select {...props} value={date} onChange={(event) => { setDate(event.target.value); setValues(textOf(event.target.value)); }}>{days.map((day, back) => <option key={day} value={day}>{dayText(day, back)}</option>)}</select>}</Field>
      {TYPED.map(([name, label]) => <Field key={name} label={label}>{(props) => <input {...props} type="text" inputMode="numeric" value={values[name]} onChange={(event) => setValues((all) => ({ ...all, [name]: event.target.value }))} />}</Field>)}
    </div>
    <div className="form-actions"><Button onClick={onCancel}>Cancel</Button><Button kind="primary" type="submit" busy={saving} disabled={isEmpty && !before}>{isEmpty && before ? "Delete this day" : "Save figures"}</Button></div>
  </form>;
}

// Only what is surely the project's own is ticked in advance (lib/accounts.js): a folder also holds invented profiles, and a service those of other projects.
const likely = (proposals) => new Set(proposals.filter(({ sure }) => sure).map(keyOf));

// A name is not enough to tell which account it is: the person types the handle and makes the link.
const unknownText = (items) => {
  const services = new Intl.ListFormat("en").format([...new Set(items.map(({ service }) => service))]);
  const names = new Intl.ListFormat("en").format(items.map(({ name, label, group }) => `“${name}” (${[label, group].filter(Boolean).join(", ")})`));
  return `${services} does not give the handle of ${names}. If ${items.length > 1 ? "one of them" : "it"} belongs to this project, add the account by hand with its handle and choose it under ${services} account.`;
};

function Proposals({ project, services, accounts, onAdded, onClose }) {
  const { data: found, error: findError, busy, load } = useProposals(project);
  const [choice, setChoice] = useState(null);
  const [addError, setAddError] = useState("");
  const [saving, setSaving] = useState(false);
  const asked = found ? nameless(services, accounts, found.proposals) : [];
  const error = addError || findError;
  const chosen = new Set((found?.proposals || []).map(keyOf).filter((key) => (choice || likely(found.proposals)).has(key)));
  const toggle = (key) => { const next = new Set(chosen); if (!next.delete(key)) next.add(key); setChoice(next); };
  const add = async () => {
    setSaving(true);
    setAddError("");
    try { onAdded((await noyau.post("/accounts", { project, items: found.proposals.filter((item) => chosen.has(keyOf(item))).map(({ network, handle, links }) => ({ network, handle, links })) })).accounts); }
    catch (failure) { setAddError(failure.message); setSaving(false); }
  };
  return <section className="panel" aria-label="Accounts found">
    <header className="panel-head"><div><h2>Accounts found</h2><p>Accounts made by the project's playbooks, profile links in its folder, accounts listed by its agents and accounts of your connected services. Choose the ones that belong to this project.</p></div></header>
    {asked.map((service) => <AskAccount key={service.id} inside service={service} project={project} onFollowed={onAdded} />)}
    {error && <div className="panel-body"><Banner action={<Button busy={busy || saving} onClick={() => (addError ? add() : load())}>Try again</Button>}>{error}</Banner></div>}
    {found?.errors.map((message) => <div key={message} className="panel-body"><Banner tone="warning">{message}</Banner></div>)}
    {!found && !error && <div className="rows" aria-busy="true" aria-label="Searching">{[0, 1, 2].map((index) => <div key={index} className="row"><Skeleton width="45%" /></div>)}</div>}
    {found && !found.proposals.length && !found.unknown?.length && <p className="panel-body note">{asked.length ? "Nothing else was found." : "No new account found. Add one by hand with its handle."}</p>}
    {found && found.proposals.length > 0 && <div className="rows">{found.proposals.map((item) => <label key={keyOf(item)} className="row row--choice">
      <input type="checkbox" checked={chosen.has(keyOf(item))} onChange={() => toggle(keyOf(item))} />
      <NetworkIcon network={item.network} />
      <span className="row-text"><strong>{at(item.handle)}</strong><span>{[item.label, item.connected ? `${item.connected} is connected` : null, item.files ? `found in ${item.file}${item.files > 1 ? ` and ${plural(item.files - 1, "other file")}` : ""}` : null, item.agents ? "from your agents" : null, item.comments ? "used for comments" : null, item.playbook ? "made by this project's playbook" : null, ...item.services.map(({ name, group }) => `in ${name}${group ? `, ${group}` : ""}`)].filter(Boolean).join(" · ")}</span></span>
    </label>)}</div>}
    {found?.unknown?.length > 0 && <p className="panel-body note">{unknownText(found.unknown)}</p>}
    {found?.truncated && <p className="panel-body note">The folder is large: only part of it was searched.</p>}
    <footer className="strip strip--actions"><Button onClick={onClose}>Close</Button>{found?.proposals.length > 0 && <Button kind="primary" busy={saving} disabled={!chosen.size} onClick={add}>{chosen.size ? `Add ${plural(chosen.size, "account")}` : "Add accounts"}</Button>}</footer>
  </section>;
}

function AccountRow({ account, services, onEdit, onEnter, onRemove }) {
  const [asking, setAsking] = useState(false);
  const { status } = account;
  const connected = services.filter((service) => service.connected && linkIn(account.links, service));
  const gone = services.filter((service) => !service.connected && Object.keys(account.links).some((id) => id.split(".")[0] === service.id));
  const linked = connected.length ? `${connected.map((service) => `${service.name === account.label ? "Official API" : service.name}${service.paid ? ", billed per read" : ""}${readsFigures(service) ? "" : ", publishes only"}`).join(" and ")}${status?.partial ? ", some figures missing" : status?.code === "no-followers" ? ", no follower count" : ""}` : gone.length ? `${gone[0].name} not connected` : status?.source === "agents" ? "From your agents" : status?.source === "manual" ? "Entered by hand" : status?.note || account.byHand || "Public page";
  return <li className={account.byHand && !asking ? "row row--wrap" : "row"}>
    <NetworkIcon network={account.network} size={18} />
    <div className="row-text"><strong>{at(account.handle)}</strong><span>{account.label} · {linked}</span>{status?.lacking && <span>{status.lacking}</span>}{status?.error && <span className="row-error">{status.error}</span>}</div>
    {asking
      ? <div className="row-actions"><Button onClick={() => setAsking(false)}>Keep</Button><Button kind="danger" onClick={onRemove}>Remove and delete history</Button></div>
      : <div className="row-actions">{account.byHand && <Button label={`Enter figures of ${at(account.handle)} on ${account.label}`} onClick={onEnter}>Enter figures</Button>}<Button kind="ghost" icon="edit" label={`Edit ${at(account.handle)} on ${account.label}`} onClick={onEdit} /><Button kind="ghost" icon="trash" label={`Remove ${at(account.handle)} on ${account.label}`} onClick={() => setAsking(true)} /></div>}
  </li>;
}

// What the service says of the linked channel, for the person to compare with the account.
const channelText = ({ handle, name }, service) => {
  const named = name ? ` under the name “${name}”` : "";
  if (!handle) return `${service} gives this channel without its handle${name ? `, only${named}` : ""}.`;
  return handle.startsWith("channel/") ? `${service} gives this channel by its id, ${handle}${named ? `,${named}` : ""}.` : `In ${service}, this channel is ${at(handle)}.`;
};

function LinkCheck({ project, account, service, found, onConfirmed, onEdit }) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const who = `${at(account.handle)} on ${account.label}`;
  const confirm = async () => {
    setSaving(true);
    setError("");
    try { onConfirmed((await noyau.post(`/accounts/${account.id}/confirm-link`, { project, connection: found.connection, link: found.link })).accounts); }
    catch (failure) { setError(failure.message); setSaving(false); }
  };
  return <li className="row row--wrap">
    <NetworkIcon network={account.network} size={18} />
    <div className="row-text"><strong>Check this link: {who}</strong><span>{channelText(found, service.name)} Its posts and results go through it. Is it the right account?</span>{error && <span className="row-error" role="alert">{error}</span>}</div>
    <div className="row-actions"><Button label={`Change the link of ${who}`} onClick={onEdit}>Change</Button><Button label={`Yes, the link of ${who} is right`} busy={saving} onClick={confirm}>Yes</Button></div>
  </li>;
}

// Said once for all the accounts concerned; their rows only carry a short state.
function ServiceNotice({ accounts, onOpen, onTell }) {
  // An account filled by hand waits for no service: its row says so.
  const without = accounts.filter(({ status, byHand }) => status?.code && !byHand);
  const names = [...new Set(without.filter(({ status }) => status.code === "needs-service").map(({ label }) => label))];
  if (!without.length) return null;
  const uncounted = without.filter(({ status }) => status.code === "no-followers");
  return <Banner tone="info" action={<div className="actions"><Button onClick={() => onOpen("connections")}>Open Connections</Button>{onTell && <Button onClick={onTell}>Have an agent collect them</Button>}</div>}>
    {names.length
      ? `${new Intl.ListFormat("en").format(names)} ${names.length > 1 ? "give" : "gives"} follower counts only through a connected service. Connect one, or have an agent of the project collect the figures.`
      : uncounted.length === without.length ? `${new Intl.ListFormat("en").format(uncounted.map(({ handle, label }) => `${at(handle)} (${label})`))}: ${uncounted[0].status.note}. Connect another service for it, or have an agent of the project collect it.`
      : `No source has the figures of ${plural(without.length, "account")}. Connect another service, or have an agent of the project collect them.`}
  </Banner>;
}

export function Accounts({ project, networks, sync, agents, fromAgents, refreshed, onChanged, onOpen }) {
  const { data: accounts, error, busy, load, setData: setAccounts, setError } = usePage(`accounts/${project}`, readAccounts(project), { again: `${refreshed}/${sync?.running ? "running" : sync?.finishedAt}` });
  const { data: connections, load: readConnections } = usePage(`connections/${project}`, readServices(project));
  const services = connections || [];
  const [open, setOpen] = useState(null);
  const [telling, setTelling] = useState(false);
  // An empty project starts with the search: nothing found there is added before the user confirms.
  const offered = useRef(false);
  useEffect(() => {
    if (!accounts || offered.current) return;
    offered.current = true;
    if (!accounts.length) setOpen("find");
  }, [accounts]);
  const saved = (list) => {
    forget(project, accounts?.length ? ["proposals"] : ["proposals", ...NEED_ACCOUNTS]);
    setAccounts(list);
    setOpen(null);
    onChanged();
  };
  const remove = (id) => noyau.delete(withQuery(`/accounts/${id}`, { project })).then((reply) => saved(reply.accounts), (failure) => setError(failure.message));
  const edited = accounts?.find(({ id }) => id === open);
  const entering = accounts?.find(({ id }) => open === `figures/${id}`);
  const doubtful = (accounts || []).filter((account) => account !== edited).flatMap((account) => services.flatMap((service) => { const found = linkToCheck(service, account); return found ? [{ account, service, found }] : []; }));
  return <div className="stack">
    <div className="section-head"><div><h2>Accounts</h2><p>Social accounts followed for this project.</p></div><div className="actions"><Button icon="search" onClick={() => setOpen("find")}>Find accounts</Button><Button kind={open ? "secondary" : "primary"} icon="plus" onClick={() => setOpen("add")}>Add account</Button></div></div>
    {error && <Banner action={<Button busy={busy} onClick={() => load()}>Try again</Button>}>{error}</Banner>}
    <VaultKeys project={project} services={connections} accounts={accounts} isSearching={open === "find"} onConnected={() => { forget(project, ["proposals"]); readConnections(); load(); onChanged(); }} onFollowed={saved} />
    {accounts?.length > 0 && <AgentsNotice agents={agents} added={fromAgents} />}
    {accounts && <ServiceNotice accounts={accounts} onOpen={onOpen} onTell={telling ? null : () => setTelling(true)} />}
    {accounts?.length > 0 && telling && <AgentInstructions accounts={accounts} onClose={() => setTelling(false)} />}
    {doubtful.length > 0 && <section className="panel" aria-label="Links to check"><ul className="rows">{doubtful.map((item) => <LinkCheck key={`${item.account.id}/${item.found.link}`} project={project} {...item} onConfirmed={setAccounts} onEdit={() => setOpen(item.account.id)} />)}</ul></section>}
    {open === "find" && <Proposals project={project} services={services} accounts={accounts || []} onAdded={saved} onClose={() => setOpen(null)} />}
    {(open === "add" || edited) && <AccountForm key={open} project={project} account={edited} networks={networks} services={services} agents={agents} onSaved={saved} onCancel={() => setOpen(null)} />}
    {entering && <FiguresForm key={open} project={project} account={entering} onSaved={saved} onCancel={() => setOpen(null)} />}
    {!accounts && !error && <div className="panel rows" aria-busy="true" aria-label="Reading accounts">{[0, 1, 2].map((index) => <div key={index} className="row"><Skeleton width="45%" /></div>)}</div>}
    {accounts && (accounts.length
      ? <section className="panel" aria-label="Followed accounts"><ul className="rows">{accounts.map((account) => <AccountRow key={account.id} account={account} services={services} onEdit={() => setOpen(account.id)} onEnter={() => setOpen(`figures/${account.id}`)} onRemove={() => remove(account.id)} />)}</ul><footer className="strip"><span>{plural(accounts.length, "account")}</span><span>{sync?.running ? "Updating…" : sync?.finishedAt ? `Updated ${ago(sync.finishedAt)}` : ""}</span></footer></section>
      : !open && <Empty title="No accounts" action={<Button onClick={() => setOpen("find")}>Find accounts</Button>}>Search the project's folder for its profiles, or add one by hand.</Empty>)}
  </div>;
}
