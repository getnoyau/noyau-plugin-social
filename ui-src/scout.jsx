// What works now on each channel of the project, found by AI on public pages: no topic to type, every idea with its sources.
import { useState } from "react";
import { noyau } from "./bridge.js";
import { ago, list, shortDate } from "./format.js";
import { Outside, Preparing, ZONE } from "./insight.jsx";
import { NetworkIcon } from "./network-icon.jsx";
import { Banner, Button, Empty, Field, Icon } from "./ui.jsx";

const STATES = { waiting: "Waiting", reading: "Reading…", done: "Done", closed: "Not readable publicly", failed: "Failed" };
const TONES = { done: "published", failed: "failed" };

// Tomorrow at 10:00 here: a draft needs a place in the calendar, the person moves it.
function tomorrow(now = new Date()) {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 10);
  return day.toISOString();
}

function Niche({ data, project, onChange }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (value) => {
    setBusy(true);
    setError("");
    try { onChange(await noyau.put("/scout/niche", { project, text: value })); setEditing(false); } catch (failure) { setError(failure.message); }
    setBusy(false);
  };
  if (editing) {
    return <form className="form form--inside" aria-label="Niche of this project" noValidate onSubmit={(event) => { event.preventDefault(); save(text); }}>
      <Field label="Niche" hint="One sentence. Leave it empty to let Noyau find it again from the project." error={error}>{(props) => <textarea {...props} rows={2} maxLength={240} value={text} onChange={(event) => setText(event.target.value)} />}</Field>
      <div className="form-actions"><Button onClick={() => setEditing(false)}>Cancel</Button><Button kind="primary" type="submit" busy={busy}>Save</Button></div>
    </form>;
  }
  const { niche } = data;
  return <div className="scout-niche">
    <div className="scout-niche-text">
      <span className="caption">Niche</span>
      {niche ? <p>{niche.text}</p> : <p className="note">Found from the project at the first analysis.</p>}
      {niche && <p className="note">{niche.edited ? "Written by you." : niche.from.length ? `Found by AI from ${list(niche.from)}.` : "Found by AI from the project's name."}</p>}
    </div>
    <Button icon="edit" onClick={() => { setText(niche?.text || ""); setError(""); setEditing(true); }}>{niche ? "Correct" : "Write it"}</Button>
  </div>;
}

function Progress({ data }) {
  return <div className="panel-body scout-progress" role="status">
    <p className="note">{data.phase === "niche" ? "Reading the project to find its niche…" : "Searching public pages for each channel. This takes a few minutes."}</p>
    <ul className="scout-states">{data.channels.map(({ network, label, state }) => <li key={network}><NetworkIcon network={network} size={16} /><span>{label}</span><span className="state" data-status={TONES[state]}>{STATES[state]}</span></li>)}</ul>
  </div>;
}

function Finding({ finding, project, onAdded }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const add = async () => {
    setBusy(true);
    setError("");
    try { onAdded(await noyau.post("/scout/draft", { project, id: finding.id, at: tomorrow(), timezone: ZONE })); } catch (failure) { setError(failure.message); }
    setBusy(false);
  };
  return <li className="trend">
    <div className="trend-head">{finding.format && <span className="state">{finding.format}</span>}<span className="note">Seen {shortDate(finding.seen)}</span></div>
    <h3>{finding.title}</h3>
    <p>{finding.why}</p>
    <div className="scout-idea">
      <p className="trend-idea"><Icon name="bulb" /><span><strong>Post idea</strong> {finding.idea}</span></p>
      {finding.added ? <span className="state" data-status="published"><Icon name="check" size={12} /> Draft in the calendar</span> : <Button icon="calendar" busy={busy} onClick={add}>Add to calendar</Button>}
    </div>
    {error && <p className="field-error" role="alert">{error}</p>}
    <ul className="facts" aria-label="Sources">{finding.links.map(({ url, title, source, date, checked }) => <li key={url}><Outside url={url} label={`${source}: ${title}`}>{source || new URL(url).hostname}</Outside><span>{checked ? (date ? shortDate(date) : "Read") : "Example, not read by Noyau"}</span></li>)}</ul>
  </li>;
}

function Channel({ channel, project, onAdded }) {
  const empty = !channel.general.length && !channel.niche.length;
  return <section className="panel" aria-label={`Trends on ${channel.label}`}>
    <header className="panel-head"><div><h2><NetworkIcon network={channel.network} size={18} />{channel.label}</h2><p>{channel.at ? `Searched ${shortDate(channel.at)}${channel.by ? ` by ${channel.by}${channel.insteadOf ? `, because ${channel.insteadOf} could not answer` : ""}` : ""}` : "Not searched yet"}</p></div>
      {channel.state !== "done" && <span className="state" data-status={TONES[channel.state]}>{STATES[channel.state]}</span>}</header>
    {channel.state === "closed" && <p className="panel-body note">{channel.note}</p>}
    {channel.error && <p className="panel-body note" data-error>{channel.error}{empty ? "" : " What is below is from the last search that worked."}</p>}
    {channel.general.length > 0 && <><h3 className="scout-group">Working on {channel.label} now</h3><ul className="trends">{channel.general.map((finding) => <Finding key={finding.id} finding={finding} project={project} onAdded={onAdded} />)}</ul></>}
    {channel.niche.length > 0 && <><h3 className="scout-group">In your niche</h3><ul className="trends">{channel.niche.map((finding) => <Finding key={finding.id} finding={finding} project={project} onAdded={onAdded} />)}</ul></>}
  </section>;
}

function Engine({ data, project, onChange }) {
  const [wanted, setWanted] = useState(null);
  const [error, setError] = useState("");
  const save = async (engine) => {
    setWanted(engine);
    setError("");
    try { onChange(await noyau.put("/scout/engine", { project, engine })); } catch (failure) { setError(failure.message); }
    setWanted(null);
  };
  return <Field label="AI used for research" error={error}>{(props) => <select {...props} value={wanted ?? data.engine} disabled={wanted !== null} onChange={(event) => save(event.target.value)}>{data.engines.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}</select>}</Field>;
}

// `page` is the reading of "scout"; the Trends page tells when it fails.
export function ChannelTrends({ project, page: { data, readError, actError, load, act, setData } }) {
  // The switch moves at once; the saved value replaces it when the server answers.
  const [wanted, setWanted] = useState(null);
  if (!data) return readError ? null : <Preparing>Opening the channel trends.</Preparing>;
  const run = () => act(() => noyau.post("/scout/run", { project }));
  const auto = async (on) => {
    setWanted(on);
    try { setData(await noyau.put("/scout/auto", { project, on })); } catch { await load(); }
    setWanted(null);
  };
  const problem = actError || data.error;
  const shown = data.channels.filter(({ state }) => !["waiting", "reading"].includes(state) || data.channels.some((channel) => channel.at));
  return <div className="stack">
    <section className="panel" aria-label="Channel trends">
      <header className="panel-head"><div><h2>What works now on your channels</h2><p>AI searches public pages for each network this project posts on. Every idea links to the sources it rests on.</p></div>
        {data.networks.length > 0 && <Button kind="primary" icon="search" busy={data.running} onClick={run}>Analyze trends</Button>}</header>
      <div className="panel-body scout-head">
        <Niche data={data} project={project} onChange={setData} />
        <div className="scout-auto">
          {data.engines?.length > 1 && <Engine data={data} project={project} onChange={setData} />}
          <label className="check"><input type="checkbox" checked={wanted ?? data.auto} onChange={(event) => auto(event.target.checked)} /><span>Analyze again every week</span></label>
          <span className="note">{data.runAt ? `Last analysis ${ago(data.runAt)}${data.nextAt ? `, next ${shortDate(data.nextAt)}` : ""}.` : "Never analyzed yet."}</span>
        </div>
      </div>
      {problem && <div className="panel-body"><Banner action={data.networks.length ? <Button onClick={run}>Try again</Button> : null}>{problem}</Banner></div>}
      {data.running && <Progress data={data} />}
    </section>
    {!data.networks.length ? <Empty title="No channel yet">Add the project's accounts in the Accounts tab: trends are looked for on the networks it posts on.</Empty>
      : !data.runAt && !data.running && !shown.some(({ at }) => at) ? <Empty title="No analysis yet" action={<Button kind="primary" icon="search" onClick={run}>Analyze trends</Button>}>Noyau reads the project to find its niche, then looks for what works now on {list(data.networks.map(({ label }) => label))}.</Empty>
        : shown.filter(({ at, state }) => at || state === "closed" || state === "failed").map((channel) => <Channel key={channel.network} channel={channel} project={project} onAdded={(reply) => setData(reply)} />)}
  </div>;
}
