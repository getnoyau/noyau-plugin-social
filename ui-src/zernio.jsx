import { useCallback, useEffect, useState } from "react";
import { noyau } from "./bridge.js";
import { count, plural } from "./format.js";
import { NetworkIcon } from "./network-icon.jsx";
import { Banner, Button, Field, Skeleton } from "./ui.jsx";

export function ZernioSettings({ onChanged, onOpen }) {
  const [state, setState] = useState(null);
  const [key, setKey] = useState("");
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(() => { setError(""); noyau.get("/zernio").then(setState, (failure) => setError(failure.message)); }, []);
  useEffect(load, [load]);
  const run = async (work) => {
    setBusy(true);
    setError("");
    try { setState(await work()); setKey(""); setEditing(false); setAsking(false); onChanged(); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  };
  const save = (event) => { event.preventDefault(); run(() => noyau.put("/zernio", { key })); };
  const form = state && (!state.connected || editing);
  return <div className="stack">
    <div className="section-head"><div><h2>Zernio</h2><p>Zernio reads the figures of the networks you connected there and publishes the posts you schedule in Calendar.</p></div></div>
    {!state && !error && <div className="panel rows" aria-busy="true" aria-label="Reading the connection"><div className="row"><Skeleton width="45%" /></div></div>}
    {!state && error && <Banner action={<Button onClick={load}>Try again</Button>}>{error}</Banner>}
    {form && <form className="panel form" onSubmit={save} aria-label="Zernio connection" noValidate>
      <Field label="API key" hint="Create one in Zernio: read access for figures, write access to posts to schedule them. Noyau seals it and never shows it again." error={error}>{(props) => <input {...props} type="password" value={key} onChange={(event) => setKey(event.target.value)} autoComplete="off" spellCheck="false" />}</Field>
      <div className="form-actions">{editing && <Button onClick={() => { setEditing(false); setError(""); }}>Cancel</Button>}<Button kind="primary" type="submit" busy={busy}>{editing ? "Replace key" : "Connect Zernio"}</Button></div>
    </form>}
    {state?.connected && !editing && <section className="panel" aria-label="Zernio accounts">
      <header className="panel-head"><div><h2>Connected</h2><p>{state.error ? "The key is saved, but Zernio did not answer." : `${plural(state.accounts.length, "account")} found in Zernio`}</p></div><div className="actions">{asking
        ? <><Button onClick={() => setAsking(false)}>Keep</Button><Button kind="danger" busy={busy} onClick={() => run(() => noyau.delete("/zernio"))}>Delete the key</Button></>
        : <><Button onClick={() => setEditing(true)}>Replace key</Button><Button onClick={() => setAsking(true)}>Disconnect</Button></>}</div></header>
      {asking && <p className="panel-body note">Posts already scheduled stay in Zernio and will still be published. Cancel them first if you do not want them.</p>}
      {(state.error || error) && <div className="panel-body"><Banner>{state.error || error}</Banner></div>}
      {state.accounts.length > 0 && <ul className="rows">{state.accounts.map((item) => <li key={item.id} className="row"><NetworkIcon network={item.network} size={18} /><div className="row-text"><strong>@{item.handle.replace(/^@/, "")}</strong><span>{[item.profile && `Profile ${item.profile}`, item.followers !== null && `${count(item.followers)} followers`].filter(Boolean).join(" · ") || item.name}</span>{item.needsReconnection && <span className="row-error">Reconnect this account in Zernio</span>}</div></li>)}</ul>}
      <footer className="strip strip--actions"><Button kind="ghost" onClick={() => onOpen("accounts")}>Choose this project's accounts</Button></footer>
    </section>}
  </div>;
}
