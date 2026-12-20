// Performance audit: the last posts ranked, what works, and the advice written from these figures.
import { useEffect, useState } from "react";
import { noyau } from "./bridge.js";
import { ago, count, percent, plural } from "./format.js";
import { Outside, Preparing, useInsight, ZONE } from "./insight.jsx";
import { useChoice } from "./kept.js";
import { NetworkIcon } from "./network-icon.jsx";
import { Banner, Button, Empty, Icon, Segmented } from "./ui.jsx";

const FORMATS = { video: "Video", carousel: "Carousel", image: "Image", text: "Text" };
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const BLOCKS = [0, 1, 2, 3, 4, 5];
const SORTS = [{ value: "rate", label: "Engagement" }, { value: "audience", label: "Reach" }, { value: "at", label: "Time" }];
const ORDERS = { rate: ["Best first", "Worst first"], audience: ["Highest first", "Lowest first"], at: ["Newest first", "Oldest first"] };
const ADVICE_EVERY = 7;
const STANDS_OUT = 1.2;

const two = (value) => String(value).padStart(2, "0");
const hours = (block) => `${two(block * 4)}–${two(block * 4 + 4)}h`;
const times = (value) => `${value >= 10 ? Math.round(value) : value.toFixed(1)}×`;
const moments = (timeZone) => new Intl.DateTimeFormat("en", { timeZone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

// 1× is the usual post of the same account.
const Usual = ({ value }) => (value === null ? <span className="usual">—</span> : <span className="usual" data-tone={value >= STANDS_OUT ? "up" : value <= 0.8 ? "down" : undefined} title="Compared with the usual post of the same account">{times(value)}</span>);

function Advice({ data, onWrite }) {
  const { advice, adviceError, counted, postsForAdvice, running } = data;
  const missing = postsForAdvice - counted;
  return <section className="panel panel--inline" aria-label="What to do next">
    <header className="panel-head"><div><h2>What to do next</h2><p>{advice ? `Written by AI from the figures below, ${ago(advice.at)}. New advice every ${ADVICE_EVERY} days.` : "Advice written by AI from the figures below."}</p></div>{missing <= 0 && <div className="actions"><Button icon="refresh" busy={running} onClick={onWrite}>Write again</Button></div>}</header>
    {adviceError && <div className="panel-body"><Banner>{adviceError}</Banner></div>}
    {advice ? <ol className="advice">{advice.items.map((item) => <li key={item.title}>
      <h3>{item.title}</h3><p>{item.action}</p>{item.why && <p className="advice-why">{item.why}</p>}
      <ul className="facts" aria-label="Figures behind this advice">{item.evidence.map((fact) => <li key={fact.id}><Outside url={fact.url}>{fact.label}</Outside><span>{[fact.rate === null ? null : percent(fact.rate), fact.usual === null ? null : `${times(fact.usual)} usual`, fact.url || fact.posts === 1 ? null : plural(fact.posts, "post")].filter(Boolean).join(" · ")}</span></li>)}</ul>
    </li>)}</ol> : !adviceError && <p className="panel-body note">{missing > 0 ? `Advice needs ${plural(postsForAdvice, "post")} with figures, at least two days old. ${counted ? `There ${counted === 1 ? "is" : "are"} ${counted}.` : "There are none yet."}` : "The advice is being written."}</p>}
  </section>;
}

// A post without a caption is named by what is known of it.
const named = (post, label, day) => post.text || `${label} ${post.format === "text" ? "post" : FORMATS[post.format].toLowerCase()} of ${day.format(new Date(post.at))}`;

function Ranking({ posts, total, zone, networks }) {
  const moment = moments(zone);
  const day = new Intl.DateTimeFormat("en", { timeZone: zone, day: "numeric", month: "short" });
  const labelOf = (network) => networks.find(({ id }) => id === network)?.label || "";
  const [sort, setSort] = useState("rate");
  const [reversed, setReversed] = useState(false);
  // A post without this figure is neither the best nor the worst: it stays last.
  const value = (post) => (sort === "at" ? Date.parse(post.at) : post[sort]);
  const ranked = [...posts].sort((a, b) => (value(a) === null) - (value(b) === null) || (value(b) - value(a)) * (reversed ? -1 : 1));
  return <section className="panel" aria-label="Last posts">
    <header className="panel-head"><div><h2>{total > posts.length ? `Last ${posts.length} posts` : plural(posts.length, "post")}</h2><p>Engagement: likes, comments, shares and saves for each view. Reach: views, or people reached when views are not given.</p></div></header>
    <div className="ranking-tools"><Segmented label="Sort by" options={SORTS} value={sort} onChange={(next) => { setSort(next); setReversed(false); }} /><Button icon={reversed ? "up" : "down"} onClick={() => setReversed(!reversed)}>{ORDERS[sort][Number(reversed)]}</Button></div>
    <ol className="ranking">{ranked.map((post, index) => <li key={post.id}>
      <span className="ranking-place">{index + 1}</span>
      <NetworkIcon network={post.network} size={16} />
      <div className="ranking-text"><Outside url={post.url}>{named(post, labelOf(post.network), day)}</Outside><span>{moment.format(new Date(post.at))} · {FORMATS[post.format]}{post.fresh ? " · still growing" : ""}</span></div>
      <dl className="ranking-figures">
        <div><dt>Reach</dt><dd>{post.audience === null ? "—" : count(post.audience)}</dd></div>
        <div><dt>Engagement</dt><dd>{post.rate === null ? "—" : percent(post.rate)}</dd></div>
        <div><dt>vs usual</dt><dd><Usual value={post.usual} /></dd></div>
      </dl>
    </li>)}</ol>
  </section>;
}

function Groups({ title, note, items, name, empty }) {
  const best = Math.max(...items.map(({ usual, rate }) => usual ?? rate ?? 0), 0.0001);
  return <section className="panel" aria-label={title}>
    <header className="panel-head"><div><h2>{title}</h2><p>{note}</p></div></header>
    {items.length ? <ul className="groups">{items.map((item) => <li key={name(item)}>
      <strong>{name(item)}</strong>
      <span className="bar" aria-hidden="true"><i style={{ width: `${Math.max(2, ((item.usual ?? item.rate ?? 0) / best) * 100)}%` }} data-weak={item.enough ? undefined : true} /></span>
      <span className="groups-figure">{item.rate === null ? "—" : percent(item.rate)}</span><Usual value={item.usual} />
      <span className="groups-posts">{plural(item.posts, "post")}{item.enough ? "" : ", too few to be sure"}</span>
    </li>)}</ul> : <p className="panel-body note">{empty}</p>}
  </section>;
}

function Slots({ slots, zone }) {
  const at = (weekday, block) => slots.find((slot) => slot.weekday === weekday && slot.block === block);
  const sure = slots.some(({ enough }) => enough);
  const best = slots.find(({ enough, usual }) => enough && usual >= STANDS_OUT);
  return <section className="panel" aria-label="Best times">
    <header className="panel-head"><div><h2>Best times</h2><p>{best ? `${best.weekday} ${hours(best.block)} works best so far.` : sure ? "No time stands out yet." : "No time has three posts yet, so each figure is only a hint."} Times of {zone.replace(/_/g, " ")}.</p></div></header>
    <div className="slots-wrap"><table className="slots"><thead><tr><th scope="col"><span className="sr-only">Hours</span></th>{DAYS.map((day) => <th key={day} scope="col">{day}</th>)}</tr></thead>
      <tbody>{BLOCKS.map((block) => <tr key={block}><th scope="row">{hours(block)}</th>{DAYS.map((day) => {
        const slot = at(day, block);
        const strength = slot?.usual ?? null;
        return <td key={day}>{slot ? <span className="slot" data-weak={slot.enough ? undefined : true} style={{ "--strength": `${Math.round(Math.min(1, Math.max(0.12, (strength ?? 1) / 2)) * 35)}%` }} title={`${day} ${hours(block)}: ${plural(slot.posts, "post")}, ${slot.rate === null ? "no rate" : `${percent(slot.rate)} engagement`}`}>{strength === null ? slot.posts : times(strength)}</span> : <span className="slot slot--none"><span className="sr-only">No post</span></span>}</td>;
      })}</tr>)}</tbody></table></div>
    <footer className="strip strip--wrap"><span>1× is this account's usual post. Dashed: fewer than 3 posts.</span></footer>
  </section>;
}

export function Audit({ project, refreshed, onOpen }) {
  const [network, setNetwork] = useChoice(`audit/${project}/network`, null);
  const { data, error, busy, load, act } = useInsight("audit", project, refreshed, { network });
  const start = (advice) => act(() => noyau.post("/audit", { project, zone: ZONE, advice }));
  const untouched = data && data.accounts > 0 && !data.readAt && !data.running && !data.error;
  useEffect(() => { if (untouched) start(false); }, [untouched]);
  if (!data) return error ? <Banner action={<Button busy={busy} onClick={() => load()}>Try again</Button>}>{error}</Banner> : <Preparing>Opening the audit.</Preparing>;
  if (!data.accounts) return <Empty title="No account yet" action={<Button kind="primary" onClick={() => onOpen("accounts")}>Add accounts</Button>}>Add this project's social accounts to see which posts work.</Empty>;
  const problem = error || data.error;
  if (!data.readAt) return problem ? <Banner action={<Button onClick={() => start(false)}>Try again</Button>}>{problem}</Banner> : <Preparing>Reading the posts of the last {data.days} days. This takes up to a minute.</Preparing>;
  return <div className="stack">
    {problem && <Banner action={<Button onClick={() => start(false)}>Try again</Button>}>{problem}</Banner>}
    {data.networks.length > 1 && <div className="chips" role="group" aria-label="Network">
      <button type="button" className="chip" aria-pressed={!data.network} onClick={() => setNetwork(null)}>All</button>
      {data.networks.map(({ id, label }) => <button key={id} type="button" className="chip" aria-pressed={data.network === id} onClick={() => setNetwork(id)}><NetworkIcon network={id} size={14} />{label}</button>)}
    </div>}
    {data.skipped.length > 0 && <section className="panel" aria-label="Accounts left out"><ul className="rows">{data.skipped.map(({ label, reason }) => <li key={label} className="row"><Icon name="alert" /><div className="row-text"><strong>{label}</strong><span>{reason}</span></div></li>)}</ul></section>}
    {data.total ? <>
      <Advice data={data} onWrite={() => start(true)} />
      <Ranking networks={data.networks} key={data.network} posts={data.posts} total={data.total} zone={data.zone} />
      <Slots slots={data.slots} zone={data.zone} />
      <Groups title="Formats" note={`What ${plural(data.counted, "post")} of the last ${data.days} days show.`} items={data.formats} name={({ format }) => FORMATS[format]} empty="No figures yet." />
      <Groups title="Hashtags" note="Hashtags used at least twice." items={data.tags} name={({ tag }) => tag} empty="No hashtag was used twice in this period." />
      <p className="note">{data.running ? "Updating…" : `Figures read ${ago(data.readAt)}, then once a day.`}</p>
    </> : <Empty title="No post to rank" action={data.skipped.length ? <Button kind="primary" onClick={() => onOpen("connections")}>Open Connections</Button> : <Button busy={data.running} onClick={() => start(false)}>Read again</Button>}>No post with figures was found in the last {data.days} days.</Empty>}
  </div>;
}
