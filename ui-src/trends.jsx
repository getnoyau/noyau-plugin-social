// Trends of the niche: subjects and ways of posting, hashtags and sounds, each with its source and date.
import { useEffect, useRef, useState } from "react";
import { noyau, withQuery } from "./bridge.js";
import { ago, count, list, percent, plural, shortDate, signed } from "./format.js";
import { Outside, Preparing, useInsight } from "./insight.jsx";
import { useChoice } from "./kept.js";
import { NetworkIcon } from "./network-icon.jsx";
import { ChannelTrends } from "./scout.jsx";
import { Banner, Button, Empty, Field, Icon, Segmented } from "./ui.jsx";

const growthText = ({ growth }) => (growth === null ? "New" : signed(percent(Math.abs(growth), 0), growth));

const KINDS = [{ value: "", label: "All" }, { value: "topic", label: "Topics" }, { value: "format", label: "Formats" }];
const split = (text) => text.split(",").map((value) => value.trim()).filter(Boolean);

function Niche({ data, onSave, onCancel, busy, error }) {
  const [topics, setTopics] = useState(data.topics.join(", "));
  const [language, setLanguage] = useState(data.language);
  const free = data.suggestions.filter((value) => !split(topics).some((topic) => topic.toLowerCase().replace(/\s/g, "") === value));
  return <form className="form form--inside" aria-label="Topics of this project" noValidate onSubmit={(event) => { event.preventDefault(); onSave({ topics: split(topics), language, seen: data.topics }); }}>
    <div className="niche-fields">
      <Field label="Topics" hint={`Up to ${data.limits.topics}, separated by commas. Be precise.`} error={error}>{(props) => <input type="text" {...props} value={topics} placeholder="piano, sheet music, learn piano" onChange={(event) => setTopics(event.target.value)} />}</Field>
      <Field label="Language of the posts" hint="Posts in other languages are left out.">{(props) => <select {...props} value={language} onChange={(event) => setLanguage(event.target.value)}>{data.languages.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</select>}</Field>
    </div>
    {free.length > 0 && <div className="niche-ideas"><span className="caption">From your own hashtags</span><div className="chips chips--wrap">{free.map((value) => <button key={value} type="button" className="chip" onClick={() => setTopics([...split(topics), value].join(", "))}><Icon name="plus" size={12} />{value}</button>)}</div></div>}
    {data.document && !data.document.found && <p className="note">To fill this by itself, add a “Niche” or “Topics” heading with a list of topics to {data.document.file || "a brand document of the project, such as brand.md"}.</p>}
    <div className="form-actions">{onCancel && <Button onClick={onCancel}>Cancel</Button>}<Button kind="primary" type="submit" busy={busy}>Save and read</Button></div>
  </form>;
}

// Where the topics come from, and what the documents ask that could not be done.
function Written({ data: { document, topics } }) {
  if (!document?.found) return null;
  const from = list(document.files);
  return <div className="panel-body niche-from">
    {document.topics > 0 && <p className="note">{document.topics === topics.length ? `Topics from ${from}. Your changes are kept.` : `${document.topics} of ${plural(topics.length, "topic")} from ${from}. Your changes are kept.`}</p>}
    {document.notes.length > 0 && <ul className="note" aria-label="Left out">{document.notes.map((text) => <li key={text}>{text}</li>)}</ul>}
  </div>;
}

function Follows({ data, project, onChange }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const run = async (name, work) => {
    setBusy(name);
    setError("");
    try { onChange(await work()); if (name === "add") setValue(""); } catch (failure) { setError(failure.message); }
    setBusy("");
  };
  return <section className="panel" aria-label="Accounts you follow">
    <header className="panel-head"><div><h2>Accounts you follow</h2><p>Competitors or media of the niche: a Telegram channel, a Bluesky account, or a site with a news feed.</p></div></header>
    {data.follows.length > 0 && <ul className="rows rows--top">{data.follows.map(({ id, name, page, kind, written }) => <li key={id} className="row"><div className="row-text"><strong><Outside url={page}>{name}</Outside></strong><span>{{ telegram: "Telegram channel", bluesky: "Bluesky account", site: "Site" }[kind]}{written && data.document ? ` · from ${list(data.document.files)}` : ""}</span></div><Button icon="trash" label={`Stop following ${name}`} busy={busy === id} onClick={() => run(id, () => noyau.delete(withQuery(`/trends/follows/${id}`, { project })))} /></li>)}</ul>}
    {data.follows.length < data.limits.follows && <form className="form form--inside" noValidate onSubmit={(event) => { event.preventDefault(); run("add", () => noyau.post("/trends/follows", { project, value })); }}>
      <Field label="Add an account" hint="Instagram, TikTok, X and YouTube do not let their public pages be read." error={error}>{(props) => <div className="follow-add"><input type="text" {...props} value={value} placeholder="t.me/channel, @name.bsky.social or example.com" onChange={(event) => setValue(event.target.value)} /><Button type="submit" icon="plus" busy={busy === "add"} disabled={!value.trim()}>Follow</Button></div>}</Field>
    </form>}
  </section>;
}

function Trend({ trend, fresh }) {
  return <li className="trend">
    <div className="trend-head"><span className="state">{trend.kind === "format" ? "Format" : "Topic"}</span>{fresh && <span className="state" data-status="published">New</span>}<span className="note">{fresh ? "" : `Since ${shortDate(trend.since)} · `}latest post {shortDate(trend.at)}</span></div>
    <h3>{trend.title}</h3>
    <p>{trend.what}</p>
    {trend.idea && <p className="trend-idea"><Icon name="bulb" /><span><strong>Post idea</strong> {trend.idea}</span></p>}
    <ul className="facts" aria-label="Sources">{trend.sources.map(({ url, source, by, at, text }) => <li key={url}><Outside url={url} label={`${source} ${by}: ${text}`}>{source === "Website" ? by : `${source} ${by}`}</Outside><span>{shortDate(at)}</span></li>)}</ul>
    <p className="note">{plural(trend.posts, "post")}{trend.reactions ? ` · ${plural(trend.reactions, "reaction")}` : ""}</p>
  </li>;
}

function Hashtags({ items }) {
  return <section className="panel" aria-label="Hashtags">
    <header className="panel-head"><div><h2>Hashtags</h2><p>Uses on Mastodon over the last three full days, against the three days before.</p></div></header>
    <ul className="groups groups--tags">{items.map((item) => <li key={item.tag}>
      <strong><Outside url={item.url}>{item.tag}</Outside></strong>
      <span className="groups-figure">{count(item.uses)}</span>
      <span className="usual" data-tone={item.rising && growthText(item) !== "0%" ? "up" : undefined}>{growthText(item)}</span>
      <span className="groups-posts">Used by {plural(item.authors, "author")} in the posts read · {shortDate(item.at)}</span>
    </li>)}</ul>
  </section>;
}

const Sounds = ({ items }) => <section className="panel" aria-label="Sounds">
  <header className="panel-head"><div><h2>Sounds</h2><p>What the networks list as trending. They are not specific to the niche.</p></div></header>
  {items.length ? <ul className="rows rows--top">{items.map((sound) => <li key={`${sound.network} ${sound.title} ${sound.by}`} className="row"><NetworkIcon network={sound.network} size={16} /><div className="row-text"><strong><Outside url={sound.url}>{sound.title}</Outside></strong><span>{[sound.by, sound.source, shortDate(sound.at)].filter(Boolean).join(" · ")}</span></div></li>)}</ul>
    : <p className="panel-body note">Sounds need an Instagram account connected with Facebook Login, or a TikTok for Business account, in a connected service.</p>}
</section>;

const Sources = ({ data }) => <section className="panel" aria-label="Sources">
  <header className="panel-head"><div><h2>Sources</h2><p>{plural(data.postsRead, "post")} of the last 7 days read {ago(data.readAt)}. Read again every day.</p></div></header>
  <ul className="sources">{data.sources.map(({ name, items, error }) => <li key={name}><span>{name}</span><span data-error={error ? true : undefined}>{error || count(items)}</span></li>)}</ul>
</section>;

// The channel trends need nothing typed; the posts of chosen topics and followed accounts come after, for who wants them.
// Both are read from the same server: when it does not answer, the page says so once and reads again what is missing.
export function Trends({ project, refreshed }) {
  const channels = useInsight("scout", project, refreshed);
  const posts = useInsight("trends", project, refreshed);
  const unread = [channels, posts].filter(({ readError }) => readError);
  const again = () => { for (const { load } of unread) load(); };
  return <div className="stack">
    {unread.length > 0 && <Banner action={<Button busy={unread.some(({ busy }) => busy)} onClick={again}>Try again</Button>}>{[...new Set(unread.map(({ readError }) => readError))].join(" ")}</Banner>}
    <ChannelTrends project={project} page={channels} />
    <NichePosts project={project} page={posts} />
  </div>;
}

function NichePosts({ project, page: { data, readError, actError, load, act, setData } }) {
  const [editing, setEditing] = useState(false);
  const [kind, setKind] = useChoice(`trends/${project}/kind`, "");
  const [busy, setBusy] = useState(false);
  const [topicError, setTopicError] = useState("");
  const [unread, setUnread] = useState(false);
  // The brand documents, read once in the background when they are due.
  const asked = useRef(false);
  const due = data?.due === true;
  useEffect(() => {
    if (!due) { asked.current = false; return; }
    if (asked.current) return;
    asked.current = true;
    setUnread(false);
    noyau.post("/trends/document", { project }).then(() => load(), () => setUnread(true));
  }, [due, project, load]);
  if (!data) return readError ? null : <Preparing>Opening the trends.</Preparing>;
  const save = async (change) => {
    setBusy(true);
    setTopicError("");
    try { setData(await noyau.put("/trends", { project, ...change })); setEditing(false); } catch (failure) { setTopicError(failure.message); }
    setBusy(false);
  };
  const chosen = data.topics.length > 0;
  const readable = chosen || data.follows.length > 0;
  if (due && !unread && !readable) return <Preparing>Looking for the niche in the project's brand documents.</Preparing>;
  const problem = actError || data.error;
  const read = () => act(() => noyau.post("/trends/read", { project }));
  const shown = data.trends.filter((trend) => !kind || trend.kind === kind);
  const fresh = (trend) => trend.since === data.trendsAt && data.trends.some(({ since }) => since < data.trendsAt);
  return <div className="stack">
    {problem && <Banner action={<Button onClick={() => (readable ? read() : load())}>Try again</Button>}>{problem}</Banner>}
    <section className="panel" aria-label="Topics to follow">
      <header className="panel-head"><div><h2>Topics to follow</h2><p>{chosen ? `${data.languages.find(({ value }) => value === data.language).label}. Posts of these topics are read every day.` : "Optional. Name topics to read their public posts of the week every day."}</p></div>
        {chosen && !editing && <div className="actions"><Button icon="edit" aria-label="Edit topics" onClick={() => { setTopicError(""); setEditing(true); }}>Edit</Button><Button icon="refresh" busy={data.running} onClick={read}>Read now</Button></div>}
        {!chosen && !editing && <Button icon="plus" onClick={() => { setTopicError(""); setEditing(true); }}>Add topics</Button>}</header>
      {chosen && !editing ? <ul className="topics">{data.topics.map((topic) => <li key={topic}>{topic}</li>)}</ul> : editing ? <Niche data={data} busy={busy} error={topicError} onSave={save} onCancel={() => setEditing(false)} /> : null}
      {!editing && <Written data={data} />}
      {unread && <p className="panel-body note">The brand documents of this project could not be read. They will be read again the next time.</p>}
    </section>
    {data.running && !data.readAt ? <Preparing>Reading this week's posts, then sorting them. This takes about a minute.</Preparing> : data.readAt ? <>
      {data.running && <p className="note" role="status">Reading this week's posts…</p>}
      {data.aiError && <Banner action={<Button busy={data.running} onClick={read}>Try again</Button>}>{data.aiError}{data.trends.length ? ` These trends are from ${shortDate(data.trendsAt)}.` : ""}</Banner>}
      {data.trends.length > 0 && <section className="panel" aria-label="Trends">
        <header className="panel-head"><div><h2>{plural(data.trends.length, "trend")} this week</h2><p>Grouped by AI from the public posts cited under each one.</p></div></header>
        <div className="ranking-tools"><Segmented label="Show" options={KINDS} value={kind} onChange={setKind} /></div>
        {shown.length ? <ul className="trends">{shown.map((trend) => <Trend key={trend.title} trend={trend} fresh={fresh(trend)} />)}</ul> : <p className="panel-body note">None this week.</p>}
      </section>}
      {data.hashtags.length > 0 && <Hashtags items={data.hashtags} />}
      <Sounds items={data.sounds} />
    </> : readable && !problem && !data.running ? <Empty title="Not read yet" action={<Button kind="primary" onClick={read}>Read now</Button>}>Read this week's posts of the accounts you follow.</Empty> : null}
    <Follows data={data} project={project} onChange={setData} />
    {data.readAt && <Sources data={data} />}
  </div>;
}
