// The services that read figures and publish: connect, disconnect, and the accounts each one gives access to.
import { useState } from "react";
import { noyau, withQuery } from "./bridge.js";
import { AgentsNotice } from "./agents-notice.jsx";
import { at, count, list, shortDate } from "./format.js";
import { usePage } from "./kept.js";
import { NetworkIcon } from "./network-icon.jsx";
import { ABILITIES } from "./abilities.js";
import { Banner, Button, Field, Skeleton } from "./ui.jsx";

function KeyForm({ service, busy, error, onSave, onCancel }) {
  const [key, setKey] = useState("");
  return <form className="form form--inside" onSubmit={(event) => { event.preventDefault(); onSave(key); }} aria-label={`${service.name} connection`} noValidate>
    <Field label={service.credential.label} hint={service.credential.hint} error={error}>{(props) => <input {...props} type="password" value={key} onChange={(event) => setKey(event.target.value)} autoComplete="off" spellCheck="false" />}</Field>
    <div className="form-actions">{onCancel && <Button onClick={onCancel}>Cancel</Button>}<Button kind="primary" type="submit" busy={busy}>{service.connected ? "Replace key" : `Connect ${service.name}`}</Button></div>
  </form>;
}

// What already works without any service.
function Covered({ accounts, agents }) {
  const read = accounts.some(({ by }) => by === "agents");
  return <section className="panel" aria-label={read ? "Read by your agents" : "Read from public pages"}>
    <header className="panel-head"><div><h2>{read ? "Read by your agents" : "Read from public pages"}</h2><p>{read ? "These accounts already have their figures, without any connection." : "These accounts already have their number of followers, without any connection."}</p></div></header>
    <ul className="rows rows--top">{accounts.map(({ id, network, label, handle, by, date }) => <li key={id} className="row"><NetworkIcon network={network} size={18} /><div className="row-text"><strong>{at(handle)}</strong><span>{label} · {by === "page" ? "Public page" : agents?.source || "From your agents"}</span></div><span className="note row-date">Last figures {shortDate(date)}</span></li>)}</ul>
  </section>;
}

// "Connecting is optional" for the networks of the project that already have figures.
function optional(service, networks) {
  const held = networks.filter(({ id }) => service.networks.includes(id)).map(({ label }) => label);
  if (service.connected || !held.length) return null;
  return `${list(held)} already ${held.length > 1 ? "have" : "has"} figures without it: connecting is optional${service.can.includes("publish") ? ", and only needed to publish" : ""}.`;
}

function Service({ service, networks, alone, followed, onState, onOpen }) {
  const [mode, setMode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { id, name, connected, accounts } = service;
  const editing = mode === "key" || (alone && !connected);
  const go = (next) => { setMode(next); setError(""); };
  const run = async (work) => {
    setBusy(true);
    setError("");
    try { onState(await work()); setMode(""); } catch (failure) { setError(failure.message); }
    setBusy(false);
  };
  return <section className="panel" aria-label={name}>
    <header className="panel-head">
      <div><h2>{name}{connected && <span className="state" data-status="published">Connected</span>}</h2><p>{service.description}</p></div>
      <div className="actions">{mode === "leave"
        ? <><Button onClick={() => go("")}>Keep</Button><Button kind="danger" busy={busy} onClick={() => run(() => noyau.delete(`/connections/${id}`))}>Delete the key</Button></>
        : connected ? !editing && <><Button onClick={() => go("key")}>Replace key</Button><Button onClick={() => go("leave")}>Disconnect</Button></>
          : !editing && <Button kind="primary" onClick={() => go("key")}>Connect</Button>}</div>
    </header>
    {optional(service, networks) && <p className="panel-body note">{optional(service, networks)}</p>}
    {mode === "leave" && service.can.includes("publish") && <p className="panel-body note">Posts already scheduled stay in {name} and will still be published. Cancel them first if you do not want them.</p>}
    {editing && <KeyForm service={service} busy={busy} error={error} onSave={(key) => run(() => noyau.put(`/connections/${id}`, { key }))} onCancel={alone && !connected ? null : () => go("")} />}
    {(service.error || (!editing && error)) && <div className="panel-body"><Banner>{service.error || error}</Banner></div>}
    {connected && service.byHandle && <p className="panel-body note">Reads the accounts of your projects by their handle. There is nothing to link.</p>}
    {accounts.length > 0 && <ul className="rows" aria-label={`Accounts in ${name}`}>{accounts.map((item) => <li key={item.id} className="row"><NetworkIcon network={item.network} size={18} /><div className="row-text"><strong>{at(item.handle.replace(/^@/, ""))}</strong><span>{[item.group, item.followers !== null && `${count(item.followers)} followers`, followed(item.id) && "In this project"].filter(Boolean).join(" · ") || item.name}</span>{item.lost && <span className="row-error">Reconnect this account in {name}</span>}</div></li>)}</ul>}
    <footer className="strip strip--wrap"><span>{[...service.can.map((ability) => ABILITIES[ability]), ...(service.can.length === 1 ? ["Read only"] : []), ...(service.paid ? ["Billed per read"] : [])].join("\u00a0· ")}</span>
      {connected ? <Button kind="ghost" onClick={() => onOpen("accounts")}>Choose this project's accounts</Button> : <Button kind="ghost" onClick={() => noyau.open(service.site).catch(() => {})}>Open {name}'s site</Button>}</footer>
  </section>;
}

// Both are also what the Accounts page shows.
// The services that publish come first.
const publishes = ({ can }) => Number(can.includes("publish"));

export const readServices = async (show) => { show((await noyau.get("/connections")).services); };
export const readAccounts = (project) => async (show) => { show((await noyau.get(withQuery("/accounts", { project }))).accounts); };

const readCoverage = (project) => async (show) => { show(await noyau.get(withQuery("/coverage", { project }))); };

export function Connections({ project, refreshed, onChanged, onOpen }) {
  const { data: services, error, busy, load, setData: setServices } = usePage("connections", readServices, { again: refreshed });
  const { data: accounts, load: readAgain } = usePage(`accounts/${project}`, readAccounts(project));
  const { data: covered, load: readCovered } = usePage(`coverage/${project}`, readCoverage(project), { again: refreshed });
  const links = (accounts || []).map((account) => account.links);
  return <div className="stack">
    <div className="section-head"><div><h2>Connections</h2><p>Services that read the figures of your accounts. Some also publish the posts you schedule. They serve all your projects.</p></div></div>
    {covered?.accounts.length > 0 && <AgentsNotice agents={covered.agents} />}
    {covered?.accounts.length > 0 && <Covered accounts={covered.accounts} agents={covered.agents} />}
    {!services && !error && <div className="panel rows" aria-busy="true" aria-label="Reading the connections"><div className="row"><Skeleton width="45%" /></div></div>}
    {error && <Banner action={<Button busy={busy} onClick={() => load()}>Try again</Button>}>{error}</Banner>}
    {services && [...services].sort((a, b) => publishes(b) - publishes(a)).map((service) => <Service key={service.id} service={service} networks={covered?.networks || []} alone={services.length === 1} followed={(id) => links.some((item) => item[service.id] === id)} onState={(reply) => { setServices(reply.services); readAgain(); readCovered(); onChanged(); }} onOpen={onOpen} />)}
  </div>;
}
