// The services that read figures and publish: connect, disconnect, and the accounts each one gives access to.
import { useState } from "react";
import { noyau, withQuery } from "./bridge.js";
import { AgentKeyState, isUnderWay, useAgentKey } from "./agent-key.jsx";
import { AgentsNotice } from "./agents-notice.jsx";
import { at, count, list, plural, shortDate } from "./format.js";
import { forget, usePage } from "./kept.js";
import { ProjectMark } from "./project-picker.jsx";
import { NetworkIcon } from "./network-icon.jsx";
import { ABILITIES } from "./abilities.js";
import { Banner, Button, Field, Skeleton } from "./ui.jsx";
import { VaultKeys } from "./vault-keys.jsx";

function KeyForm({ service, replace, first, busy, error, onSave, onCancel }) {
  const [key, setKey] = useState("");
  const [only, setOnly] = useState(false);
  return <form className="form form--inside" onSubmit={(event) => { event.preventDefault(); onSave(key, only); }} aria-label={`${service.name} connection`} noValidate>
    <Field label={service.credential.label} hint={service.credential.hint} error={error}>{(props) => <input {...props} type="password" value={key} onChange={(event) => setKey(event.target.value)} autoComplete="off" spellCheck="false" />}</Field>
    {!replace && first && <label className="check"><input type="checkbox" checked={only} onChange={(event) => setOnly(event.target.checked)} /><span>Use this key for this project only</span></label>}
    <div className="form-actions">{onCancel && <Button onClick={onCancel}>Cancel</Button>}<Button kind="primary" type="submit" busy={busy}>{replace ? "Replace key" : `Connect ${service.name}`}</Button></div>
  </form>;
}

// What already works without any service.
function Covered({ accounts, agents }) {
  const has = (source) => accounts.some(({ by }) => by === source);
  const [title, text] = has("agents") ? ["Read by your agents", "These accounts already have their figures, without any connection."]
    : has("page") ? ["Read from public pages", "These accounts already have their number of followers, without any connection."]
      : ["Entered by hand", "These accounts have the figures you typed, without any connection."];
  return <section className="panel" aria-label={title}>
    <header className="panel-head"><div><h2>{title}</h2><p>{text}</p></div></header>
    <ul className="rows rows--top">{accounts.map(({ id, network, label, handle, by, date }) => <li key={id} className="row"><NetworkIcon network={network} size={18} /><div className="row-text"><strong>{at(handle)}</strong><span>{label} · {by === "page" ? "Public page" : by === "manual" ? "Entered by hand" : agents?.source || "From your agents"}</span></div><span className="note row-date">Last figures {shortDate(date)}</span></li>)}</ul>
  </section>;
}

// "Connecting is optional" for the networks of the project that already have figures.
function optional(service, networks) {
  const held = networks.filter(({ id }) => service.networks.includes(id)).map(({ label }) => label);
  if (service.connected || !held.length) return null;
  return `${list(held)} already ${held.length > 1 ? "have" : "has"} figures without it: connecting is optional${service.can.includes("publish") ? ", and only needed to publish" : ""}.`;
}

// Project names with their logos, in a sentence.
const Projects = ({ items }) => items.map((project, index) => <span key={project.id} className="project-ref">{index ? (index === items.length - 1 ? " and " : ", ") : ""}<ProjectMark project={project} size={16} />{project.name}</span>);
const usedBy = (items) => (items.length ? <>Used by <Projects items={items} /></> : "Not used by another project");

// One connection of a service: its name, the projects behind it, and what can be done with it.
const ConnectionRow = ({ name, about, children }) => <li className="row row--wrap"><div className="row-text"><strong>{name}</strong><span>{about}</span></div><div className="row-actions">{children}</div></li>;

function NameForm({ connection, busy, error, onSave, onCancel }) {
  const [name, setName] = useState(connection.name);
  return <form className="form form--inside" onSubmit={(event) => { event.preventDefault(); onSave(name); }} aria-label={`Rename ${connection.name}`} noValidate>
    <Field label="Name of the connection" error={error}>{(props) => <input {...props} type="text" value={name} maxLength={40} onChange={(event) => setName(event.target.value)} autoComplete="off" />}</Field>
    <div className="form-actions"><Button onClick={onCancel}>Cancel</Button><Button kind="primary" type="submit" busy={busy}>Save name</Button></div>
  </form>;
}

// Forms opened from a service: a new key for this project, another key in place of the saved one, another name, and the question before a key is deleted.
const FORMS = { add: "add", replace: "replace", name: "name", leave: "leave" };

function Service({ service, project, projectOf, networks, alone, followed, onState, onOpen }) {
  const [mode, setMode] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const { id, name, connected, connection, choices, accounts } = service;
  // The very first key of a service serves every project that does not choose, unless the user keeps it for this one.
  const first = !connected && !choices.length;
  const agent = useAgentKey(id, project, service.creates && !connected, () => run("agent", () => noyau.get(withQuery("/connections", { project }))));
  const making = agent.available && !connected;
  const form = mode || (alone && first && !making ? FORMS.add : "");
  const go = (next) => { setMode(next); setError(""); };
  const run = async (what, work) => {
    setBusy(what);
    setError("");
    try { onState(await work()); setMode(""); } catch (failure) { setError(failure.message); }
    setBusy("");
  };
  const saveKey = (key, only) => run("save", () => (form === FORMS.replace
    ? noyau.put(`/connections/${connection.id}`, { key, project, shared: true })
    : noyau.put(`/connections/${id}`, { key, project, ...(first && !only ? { shared: true } : { separate: true }) })));
  const use = (other) => run(other || "none", () => noyau.put(`/connections/${id}/use`, { project, connection: other }));
  const sharedWith = connected ? connection.projects.map(projectOf).filter(Boolean) : [];
  const left = service.held.filter((item) => item.id !== connection?.id);
  return <section className="panel" aria-label={name}>
    <header className="panel-head">
      <div><h2>{name}{connected && <span className="state" data-status="published">Connected</span>}</h2><p>{service.description}</p></div>
      {form !== FORMS.add && form !== FORMS.replace && <div className={making ? "actions actions--wide" : "actions"}>{form === FORMS.leave
        ? <><Button onClick={() => go("")}>Keep</Button><Button kind="danger" busy={busy === "leave"} onClick={() => run("leave", () => noyau.delete(withQuery(`/connections/${connection.id}`, { project })))}>Delete the key</Button></>
        : connected ? <><Button onClick={() => go(FORMS.replace)}>Replace key</Button><Button onClick={() => go(FORMS.leave)}>Disconnect</Button></>
          : making ? <>
            <Button onClick={() => go(FORMS.add)}>I already have a key</Button>
            {!isUnderWay(agent) && <Button kind={first ? "primary" : "secondary"} busy={agent.busy || busy === "agent"} onClick={agent.start}>{agent.setup?.status === "failed" ? "Try again" : first ? `Connect ${name}` : "Create a separate key"}</Button>}
          </>
          : <Button kind={first ? "primary" : "secondary"} disabled={agent.asking} onClick={() => go(FORMS.add)}>{first ? "Connect" : "Add a separate key"}</Button>}</div>}
    </header>
    {optional(service, networks) && <p className="panel-body note">{optional(service, networks)}</p>}
    {form === FORMS.leave && (sharedWith.length > 0 || service.can.includes("publish")) && <p className="panel-body note">{[
      sharedWith.length > 0 && `${list(sharedWith.map(({ name: other }) => other))} ${sharedWith.length > 1 ? "use" : "uses"} this connection too and will lose it.`,
      service.can.includes("publish") && (service.handsOver ? `Posts ${name} already has will still be published. Cancel them first if you do not want them. The others will not be: Social gives them later, with this key.` : service.holds ? "Posts already scheduled with this key will not be published: Social sends them itself, at their time." : `Posts already scheduled stay in ${name} and will still be published. Cancel them first if you do not want them.`),
    ].filter(Boolean).join(" ")}</p>}
    {left.map((item) => <p key={`${item.id}${item.lost ? " lost" : ""}`} className="panel-body note">{item.lost ? `${plural(item.count, "scheduled post")} of this project will not be published: the key was deleted. Schedule ${item.count > 1 ? "them" : "it"} again once ${name} is connected.` : `${plural(item.count, "scheduled post")} of this project ${item.count > 1 ? "stay" : "stays"} with ${service.handsOver ? name : item.name} and will still be published from there.`}</p>)}
    {making && form === "" && <AgentKeyState name={name} agent={agent} />}
    {(form === FORMS.add || form === FORMS.replace) && <KeyForm key={form} service={service} replace={form === FORMS.replace} first={first} busy={busy === "save"} error={error} onSave={saveKey} onCancel={mode ? () => go("") : null} />}
    {form === FORMS.name && <NameForm connection={connection} busy={busy === "save"} error={error} onSave={(next) => run("save", () => noyau.patch(`/connections/${connection.id}`, { name: next, project }))} onCancel={() => go("")} />}
    {(service.error || (error && ["", FORMS.leave].includes(form))) && <div className="panel-body"><Banner>{service.error || error}</Banner></div>}
    {connected && form !== FORMS.name && <ul className="rows" aria-label={`${name} connection of this project`}><ConnectionRow name={connection.name} about={sharedWith.length ? <>Shared with <Projects items={sharedWith} /></> : "Only this project uses it"}>
      {sharedWith.length > 0 && <><Button disabled={Boolean(busy)} onClick={() => go(FORMS.add)}>Add a separate key</Button><Button busy={busy === "none"} disabled={Boolean(busy)} onClick={() => use(null)}>Stop using</Button></>}
      <Button kind="ghost" icon="edit" label={`Rename ${connection.name}`} onClick={() => go(FORMS.name)} />
    </ConnectionRow></ul>}
    {choices.length > 0 && <ul className="rows" aria-label={`Other ${name} connections`}>{choices.map((item) => <ConnectionRow key={item.id} name={item.name} about={usedBy(item.projects.map(projectOf).filter(Boolean))}>
      <Button kind={connected ? "secondary" : "primary"} label={`Use for this project: ${item.name}`} busy={busy === item.id} disabled={Boolean(busy)} onClick={() => use(item.id)}>Use for this project</Button>
    </ConnectionRow>)}</ul>}
    {connected && service.byHandle && <p className="panel-body panel-body--first note">Reads the accounts of this project by their handle. There is nothing to link.</p>}
    {connected && service.note && <p className="panel-body panel-body--first note">{service.note}</p>}
    {accounts.length > 0 && <ul className="rows" aria-label={`Accounts in ${name}`}>{accounts.map((item) => <li key={item.id} className="row"><NetworkIcon network={item.network} size={18} /><div className="row-text"><strong>{item.handle && !item.unknown ? at(item.handle.replace(/^@/, "")) : item.name}</strong><span>{[item.group, item.followers !== null && `${count(item.followers)} followers`, item.publishes === true && "Can publish", item.publishes === false && "Figures only", followed(item.id) && "In this project"].filter(Boolean).join(" · ") || item.name}</span>{item.lost && <span className="row-error">Reconnect this account in {name}</span>}</div></li>)}</ul>}
    <footer className="strip strip--wrap"><span>{[...service.can.map((ability) => ABILITIES[ability]), ...(service.can.includes("publish") ? [] : ["Read only"]), ...(service.paid ? ["Billed per read"] : [])].join("\u00a0· ")}</span>
      {connected ? <Button kind="ghost" onClick={() => onOpen("accounts")}>Choose this project's accounts</Button> : <Button kind="ghost" onClick={() => noyau.open(service.site).catch(() => {})}>Open {name}'s site</Button>}</footer>
  </section>;
}

// Both are also what the Accounts page shows.
// The services that publish come first.
const publishes = ({ can }) => Number(can.includes("publish"));

export const readServices = (project) => async (show) => { show((await noyau.get(withQuery("/connections", { project }))).services); };
export const readAccounts = (project) => async (show) => { show((await noyau.get(withQuery("/accounts", { project }))).accounts); };

const readCoverage = (project) => async (show) => { show(await noyau.get(withQuery("/coverage", { project }))); };

export function Connections({ project, projects, refreshed, onChanged, onOpen }) {
  const { data: services, error, busy, load, setData: setServices } = usePage(`connections/${project}`, readServices(project), { again: refreshed });
  const { data: accounts, load: readAgain } = usePage(`accounts/${project}`, readAccounts(project));
  const { data: covered, load: readCovered } = usePage(`coverage/${project}`, readCoverage(project), { again: refreshed });
  const projectOf = (id) => projects.find((item) => item.id === id);
  const links = (accounts || []).map((account) => account.links);
  const changed = () => { forget(project, ["proposals"]); readAgain(); readCovered(); onChanged(); };
  return <div className="stack">
    <div className="section-head"><div><h2>Connections</h2><p>Services that read the figures of {projectOf(project)?.name}. Some also publish the posts you schedule. Each project can have its own keys, or use those of another project.</p></div><div className="actions"><Button icon="external" onClick={() => noyau.projectBrowser(project)}>Project browser</Button></div></div>
    <VaultKeys project={project} services={services} accounts={accounts} onConnected={() => { load(); changed(); }} onFollowed={changed} />
    {covered?.accounts.length > 0 && <AgentsNotice agents={covered.agents} />}
    {covered?.accounts.length > 0 && <Covered accounts={covered.accounts} agents={covered.agents} />}
    {!services && !error && <div className="panel rows" aria-busy="true" aria-label="Reading the connections"><div className="row"><Skeleton width="45%" /></div></div>}
    {error && <Banner action={<Button busy={busy} onClick={() => load()}>Try again</Button>}>{error}</Banner>}
    {services && [...services].sort((a, b) => publishes(b) - publishes(a)).map((service) => <Service key={service.id} service={service} project={project} projectOf={projectOf} networks={covered?.networks || []} alone={services.length === 1} followed={(id) => links.some((item) => item[service.connection?.id] === id)} onState={(reply) => { setServices(reply.services); changed(); }} onOpen={onOpen} />)}
  </div>;
}
