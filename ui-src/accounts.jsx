import { useCallback, useEffect, useState } from "react";
import { noyau, withQuery } from "./bridge.js";
import { ago, plural } from "./format.js";
import { NetworkIcon } from "./network-icon.jsx";
import { Banner, Button, Empty, Field, Skeleton } from "./ui.jsx";

const at = (handle) => (handle.includes("/") ? handle : `@${handle}`);
const keyOf = ({ network, handle }) => `${network}/${handle}`;

function AccountForm({ project, account, networks, zernio, onSaved, onCancel }) {
  const [network, setNetwork] = useState(account?.network || networks[0].id);
  const [handle, setHandle] = useState(account?.handle || "");
  const [zernioId, setZernioId] = useState(account?.zernioId || "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const options = zernio.accounts.filter((item) => item.network === network);
  const link = (id) => {
    setZernioId(id);
    const chosen = options.find((item) => item.id === id);
    if (chosen && !handle.trim()) setHandle(chosen.handle);
  };
  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    const values = { network, handle, zernioId: zernioId || null };
    try { onSaved((account ? await noyau.patch(`/accounts/${account.id}`, { project, ...values }) : await noyau.post("/accounts", { project, items: [values] })).accounts); }
    catch (failure) { setError(failure.message); setSaving(false); }
  };
  return <form className="panel form" onSubmit={save} aria-label={account ? "Edit account" : "Add account"} noValidate>
    <h2>{account ? "Edit account" : "Add account"}</h2>
    <div className="form-grid">
      <Field label="Network">{(props) => <select {...props} value={network} onChange={(event) => { setNetwork(event.target.value); setZernioId(""); }}>{networks.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}</select>}</Field>
      <Field label="Handle or profile link" error={error}>{(props) => <input {...props} type="text" value={handle} onChange={(event) => setHandle(event.target.value)} placeholder="@atlas" autoCapitalize="none" autoCorrect="off" spellCheck="false" />}</Field>
      <Field label="Zernio account" hint={zernio.connected ? (options.length ? undefined : "No account of this network in Zernio") : "Connect Zernio to link it"}>{(props) => <select {...props} value={zernioId} onChange={(event) => link(event.target.value)} disabled={!options.length}><option value="">Not linked</option>{options.map((item) => <option key={item.id} value={item.id}>{at(item.handle)}{item.profile ? ` · ${item.profile}` : ""}</option>)}</select>}</Field>
    </div>
    <div className="form-actions"><Button onClick={onCancel}>Cancel</Button><Button kind="primary" type="submit" busy={saving}>{account ? "Save changes" : "Add account"}</Button></div>
  </form>;
}

function Proposals({ project, onAdded, onClose }) {
  const [found, setFound] = useState(null);
  const [chosen, setChosen] = useState(new Set());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const load = useCallback(() => {
    setError("");
    setFound(null);
    noyau.get(withQuery("/proposals", { project })).then((reply) => {
      setFound(reply);
      // Links written in the project are likely its own; other Zernio accounts may belong to another project.
      const first = new Map();
      for (const item of reply.proposals) if (item.files && !first.has(item.network)) first.set(item.network, keyOf(item));
      setChosen(new Set(first.values()));
    }, (failure) => setError(failure.message));
  }, [project]);
  useEffect(load, [load]);
  const toggle = (key) => setChosen((before) => { const next = new Set(before); if (!next.delete(key)) next.add(key); return next; });
  const add = async () => {
    setSaving(true);
    try { onAdded((await noyau.post("/accounts", { project, items: found.proposals.filter((item) => chosen.has(keyOf(item))).map(({ network, handle, zernioId }) => ({ network, handle, zernioId })) })).accounts); }
    catch (failure) { setError(failure.message); setSaving(false); }
  };
  return <section className="panel" aria-label="Accounts found">
    <header className="panel-head"><div><h2>Accounts found</h2><p>Profile links in the project's folder and accounts connected to Zernio. Choose the ones that belong to this project.</p></div></header>
    {error && <div className="panel-body"><Banner action={<Button onClick={load}>Try again</Button>}>{error}</Banner></div>}
    {found?.zernioError && <div className="panel-body"><Banner tone="warning">{found.zernioError}</Banner></div>}
    {!found && !error && <div className="rows" aria-busy="true" aria-label="Searching">{[0, 1, 2].map((index) => <div key={index} className="row"><Skeleton width="45%" /></div>)}</div>}
    {found && !found.proposals.length && <p className="panel-body note">No new account found. Add one by hand with its handle.</p>}
    {found && found.proposals.length > 0 && <div className="rows">{found.proposals.map((item) => <label key={keyOf(item)} className="row row--choice">
      <input type="checkbox" checked={chosen.has(keyOf(item))} onChange={() => toggle(keyOf(item))} />
      <NetworkIcon network={item.network} />
      <span className="row-text"><strong>{at(item.handle)}</strong><span>{[item.label, item.files ? `found in ${item.file}${item.files > 1 ? ` and ${plural(item.files - 1, "other file")}` : ""}` : null, item.zernioId ? `in Zernio${item.zernioProfile ? `, profile ${item.zernioProfile}` : ""}` : null].filter(Boolean).join(" · ")}</span></span>
    </label>)}</div>}
    {found?.truncated && <p className="panel-body note">The folder is large: only part of it was searched.</p>}
    <footer className="strip strip--actions"><Button onClick={onClose}>Close</Button>{found?.proposals.length > 0 && <Button kind="primary" busy={saving} disabled={!chosen.size} onClick={add}>{chosen.size ? `Add ${plural(chosen.size, "account")}` : "Add accounts"}</Button>}</footer>
  </section>;
}

function AccountRow({ account, zernio, onEdit, onRemove }) {
  const [asking, setAsking] = useState(false);
  const { status } = account;
  const linked = account.zernioId ? (zernio.connected ? "Zernio" : "Zernio not connected") : "Public page";
  return <li className="row">
    <NetworkIcon network={account.network} size={18} />
    <div className="row-text"><strong>{at(account.handle)}</strong><span>{account.label} · {linked}</span>{status?.error && <span className="row-error">{status.error}</span>}</div>
    {asking
      ? <div className="row-actions"><Button onClick={() => setAsking(false)}>Keep</Button><Button kind="danger" onClick={onRemove}>Remove and delete history</Button></div>
      : <div className="row-actions"><Button kind="ghost" icon="edit" label={`Edit ${at(account.handle)} on ${account.label}`} onClick={onEdit} /><Button kind="ghost" icon="trash" label={`Remove ${at(account.handle)} on ${account.label}`} onClick={() => setAsking(true)} /></div>}
  </li>;
}

export function Accounts({ project, networks, sync, onChanged }) {
  const [accounts, setAccounts] = useState(null);
  const [zernio, setZernio] = useState({ connected: false, accounts: [] });
  const [error, setError] = useState("");
  const [open, setOpen] = useState(null);
  const load = useCallback(() => {
    setError("");
    return noyau.get(withQuery("/accounts", { project })).then((reply) => { setAccounts(reply.accounts); return reply.accounts; }, (failure) => { setError(failure.message); return null; });
  }, [project]);
  useEffect(() => {
    setAccounts(null);
    setOpen(null);
    // An empty project starts with the search: nothing is added before the user confirms.
    load().then((list) => { if (list && !list.length) setOpen("find"); });
    noyau.get("/zernio").then(setZernio, () => {});
  }, [load]);
  useEffect(() => { if (!sync?.running) load(); }, [sync?.running, sync?.finishedAt, load]);
  const saved = (list) => { setAccounts(list); setOpen(null); onChanged(); };
  const remove = (id) => noyau.delete(withQuery(`/accounts/${id}`, { project })).then((reply) => saved(reply.accounts), (failure) => setError(failure.message));
  const edited = accounts?.find(({ id }) => id === open);
  return <div className="stack">
    <div className="section-head"><div><h2>Accounts</h2><p>Social accounts followed for this project.</p></div><div className="actions"><Button icon="search" onClick={() => setOpen("find")}>Find accounts</Button><Button kind={open ? "secondary" : "primary"} icon="plus" onClick={() => setOpen("add")}>Add account</Button></div></div>
    {error && <Banner action={<Button onClick={load}>Try again</Button>}>{error}</Banner>}
    {open === "find" && <Proposals project={project} onAdded={saved} onClose={() => setOpen(null)} />}
    {(open === "add" || edited) && <AccountForm key={open} project={project} account={edited} networks={networks} zernio={zernio} onSaved={saved} onCancel={() => setOpen(null)} />}
    {!accounts && !error && <div className="panel rows" aria-busy="true" aria-label="Reading accounts">{[0, 1, 2].map((index) => <div key={index} className="row"><Skeleton width="45%" /></div>)}</div>}
    {accounts && (accounts.length
      ? <section className="panel" aria-label="Followed accounts"><ul className="rows">{accounts.map((account) => <AccountRow key={account.id} account={account} zernio={zernio} onEdit={() => setOpen(account.id)} onRemove={() => remove(account.id)} />)}</ul><footer className="strip"><span>{plural(accounts.length, "account")}</span><span>{sync?.running ? "Updating…" : sync?.finishedAt ? `Updated ${ago(sync.finishedAt)}` : ""}</span></footer></section>
      : !open && <Empty title="No accounts" action={<Button onClick={() => setOpen("find")}>Find accounts</Button>}>Search the project's folder for its profiles, or add one by hand.</Empty>)}
  </div>;
}
