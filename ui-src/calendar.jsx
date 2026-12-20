// Publishing calendar: week and month, one tag per network, and the editor of a post.
import { useCallback, useEffect, useRef, useState } from "react";
import { noyau, withQuery } from "./bridge.js";
import { dateOf, dayKey, daysOf, longDay, move, timeOf, titleOf, weekday, windowOf } from "./dates.js";
import { plural } from "./format.js";
import { NetworkMark } from "./network-tag.jsx";
import { PostEditor } from "./post-editor.jsx";
import { STATUS } from "./post-rules.js";
import { Banner, Button, Empty, Icon, Segmented, Skeleton } from "./ui.jsx";

const MODES = [{ value: "week", label: "Week" }, { value: "month", label: "Month" }];
const CELL_POSTS = 3;
const SYNC_MS = 60_000;
const NARROW = "(max-width: 759px)";
const STATUS_ICON = { published: "check", failed: "alert", cancelled: "close", draft: "edit", publishing: "refresh", approval: "clock" };

function useNarrow() {
  const [narrow, setNarrow] = useState(() => matchMedia(NARROW).matches);
  useEffect(() => {
    const query = matchMedia(NARROW);
    const change = () => setNarrow(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  return narrow;
}

const networksOf = (post) => [...new Map(post.targets.map((target) => [target.network, target.label])).entries()].map(([id, label]) => ({ id, label }));
const summaryOf = (post) => post.text.replace(/\s+/g, " ").trim() || plural(post.media.length, "file");
const stateOf = (post) => (post.unsure ? "Not confirmed" : STATUS[post.status]);

function PostButton({ post, detailed = false, onOpen }) {
  const networks = networksOf(post);
  const time = post.at ? timeOf(new Date(post.at)) : null;
  const icon = post.unsure ? "alert" : STATUS_ICON[post.status];
  return <button type="button" className={`post${detailed ? " post--detailed" : ""}`} data-status={post.unsure ? "unsure" : post.status} data-network={networks[0]?.id}
    aria-label={[time, summaryOf(post), networks.map(({ label }) => label).join(" and "), stateOf(post)].filter(Boolean).join(", ")} onClick={() => onOpen(post)}>
    <span className="post-head">{networks.length ? networks.map(({ id }) => <NetworkMark key={id} network={id} />) : <span className="mark" />}{time && <time>{time}</time>}{icon && <span className="post-state"><Icon name={icon} size={12} /></span>}</span>
    <span className="post-text">{summaryOf(post)}</span>
    {detailed && (post.status !== "scheduled" || post.unsure) && <span className="post-status">{stateOf(post)}</span>}
  </button>;
}

const AddButton = ({ day, onAdd }) => <Button kind="ghost" icon="plus" label={`New post on ${longDay(day)}`} onClick={() => onAdd(day)} />;

function MonthGrid({ days, anchor, today, byDay, onOpen, onAdd, onWeek }) {
  return <div className="month">
    <div className="month-head" aria-hidden="true">{days.slice(0, 7).map((day) => <span key={day}>{weekday(day)}</span>)}</div>
    <ul className="month-days">{days.map((day) => {
      const posts = byDay.get(day) || [];
      const shown = posts.length > CELL_POSTS ? posts.slice(0, CELL_POSTS - 1) : posts;
      return <li key={day} className="cell" aria-label={longDay(day)} data-outside={day.slice(0, 7) !== anchor.slice(0, 7) || undefined} data-today={day === today || undefined}>
        <div className="cell-head"><span className="cell-day">{dateOf(day).getDate()}</span>{day >= today && <AddButton day={day} onAdd={onAdd} />}</div>
        {shown.map((post) => <PostButton key={post.id} post={post} onOpen={onOpen} />)}
        {posts.length > shown.length && <button type="button" className="more" onClick={() => onWeek(day)}>{posts.length - shown.length} more</button>}
      </li>;
    })}</ul>
  </div>;
}

function WeekGrid({ days, today, byDay, onOpen, onAdd }) {
  return <ul className="week">{days.map((day) => <li key={day} className="week-day" aria-label={longDay(day)} data-today={day === today || undefined}>
    <div className="cell-head"><span className="week-name">{weekday(day)}</span><span className="cell-day">{dateOf(day).getDate()}</span>{day >= today && <AddButton day={day} onAdd={onAdd} />}</div>
    {(byDay.get(day) || []).map((post) => <PostButton key={post.id} post={post} detailed onOpen={onOpen} />)}
  </li>)}</ul>;
}

// On a phone the month shows marks only; the posts of the chosen day are listed below.
function PhoneMonth({ days, anchor, today, byDay, selected, onSelect, onOpen, onAdd }) {
  const posts = byDay.get(selected) || [];
  return <>
    <div className="month month--phone">
      <div className="month-head" aria-hidden="true">{days.slice(0, 7).map((day) => <span key={day}>{weekday(day).slice(0, 1)}</span>)}</div>
      <div className="month-days">{days.map((day) => {
        const list = byDay.get(day) || [];
        const networks = [...new Set(list.flatMap((post) => post.targets.map(({ network }) => network)))];
        return <button key={day} type="button" className="cell" aria-pressed={day === selected} aria-label={`${longDay(day)}${list.length ? `, ${plural(list.length, "post")}` : ""}`} data-outside={day.slice(0, 7) !== anchor.slice(0, 7) || undefined} data-today={day === today || undefined} onClick={() => onSelect(day)}>
          <span className="cell-day">{dateOf(day).getDate()}</span>
          <span className="dots">{networks.slice(0, 4).map((network) => <i key={network} data-network={network} />)}{list.length > 0 && !networks.length && <i />}</span>
        </button>;
      })}</div>
    </div>
    <DayList day={selected} today={today} posts={posts} onOpen={onOpen} onAdd={onAdd} />
  </>;
}

const DayList = ({ day, today, posts, onOpen, onAdd }) => <section className="day" aria-label={longDay(day)} data-today={day === today || undefined}>
  <header className="day-head"><h3>{longDay(day)}</h3>{day >= today && <AddButton day={day} onAdd={onAdd} />}</header>
  {posts.length ? posts.map((post) => <PostButton key={post.id} post={post} detailed onOpen={onOpen} />) : <p className="note">No posts</p>}
</section>;

const PhoneWeek = ({ days, byDay, ...props }) => <div className="agenda">{days.map((day) => <DayList key={day} day={day} posts={byDay.get(day) || []} {...props} />)}</div>;

export function Calendar({ project, refreshed, item, onOpen }) {
  const narrow = useNarrow();
  const today = dayKey(new Date());
  const [mode, setMode] = useState("month");
  const [anchor, setAnchor] = useState(today);
  const [selected, setSelected] = useState(today);
  const [network, setNetwork] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [editing, setEditing] = useState(null);
  const [missing, setMissing] = useState("");
  const asked = useRef(0);
  const days = daysOf(mode, anchor);
  const { from, to } = windowOf(days);

  // The saved calendar first, then the states read again from the services. Only the last request counts.
  const load = useCallback(async ({ quick = true } = {}) => {
    const ticket = ++asked.current;
    const mine = () => ticket === asked.current;
    const query = { project, from, to };
    setSyncing(true);
    try {
      if (quick) { const saved = await noyau.get(withQuery("/calendar", query)); if (mine()) setData((before) => ({ ...saved, posts: [...saved.posts, ...(before?.key === from + to ? before.posts.filter(({ external }) => external) : [])], key: from + to })); }
      const { error: late, ...fresh } = await noyau.post("/calendar/sync", query);
      if (mine()) { setData({ ...fresh, key: from + to }); setError(late || ""); }
    } catch (failure) { if (mine()) setError(failure.message); }
    if (mine()) setSyncing(false);
  }, [project, from, to]);
  useEffect(() => { load(); return () => { asked.current += 1; }; }, [load, refreshed]);
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === "visible") load({ quick: false }); }, SYNC_MS);
    return () => clearInterval(timer);
  }, [load]);

  const go = (day) => { setAnchor(day); setSelected(day); };
  // A post opened from a notification.
  useEffect(() => {
    if (!item) return;
    noyau.get(withQuery(`/posts/${item.id}`, { project })).then(({ post }) => { if (post.at) go(dayKey(new Date(post.at))); setEditing({ post }); }, (failure) => setMissing(failure.message));
  }, [item, project]);
  const step = (by) => go(move(mode, anchor, by));
  const add = (day) => setEditing({ day });
  const saved = (post) => {
    setEditing(null);
    if (post?.at) {
      const day = dayKey(new Date(post.at));
      if (!days.includes(day)) return go(day);
      setSelected(day);
    }
    return load();
  };

  if (!data) return error ? <Banner action={<Button onClick={() => load()}>Try again</Button>}>{error}</Banner> : <div className="stack" aria-busy="true" aria-label="Reading the calendar"><Skeleton width="50%" height={32} /><Skeleton height={420} /></div>;
  if (!data.accounts.length && !data.posts.length && !data.undated.length) return <Empty title="No accounts yet" action={<Button kind="primary" onClick={() => onOpen("accounts")}>Add accounts</Button>}>Add this project's social accounts to plan posts for them.</Empty>;
  const all = [...data.posts, ...data.undated];
  const networks = [...new Map([...data.accounts.map((account) => [account.network, account.label]), ...all.flatMap((post) => post.targets.map((target) => [target.network, target.label]))]).entries()];
  const active = networks.some(([id]) => id === network) ? network : null;
  const matches = (post) => !active || post.targets.some((target) => target.network === active);
  const byDay = new Map();
  for (const post of data.posts.filter(matches)) { const day = dayKey(new Date(post.at)); byDay.set(day, [...(byDay.get(day) || []), post]); }
  const undated = data.undated.filter(matches);
  const count = data.posts.filter((post) => matches(post) && (mode === "week" || dayKey(new Date(post.at)).slice(0, 7) === anchor.slice(0, 7))).length;
  const common = { days, anchor, today, byDay, onOpen: (post) => setEditing({ post }), onAdd: add };

  return <div className="stack">
    {missing && <Banner action={<Button onClick={() => setMissing("")}>Close</Button>}>{missing}</Banner>}
    {error && <Banner action={<Button onClick={() => load()}>Try again</Button>}>{error}</Banner>}
    {!data.connected && <Banner tone="warning" action={<Button onClick={() => onOpen("connections")}>Connect a service</Button>}>You can write drafts now. Connect a service to schedule them.</Banner>}
    <div className="toolbar">
      <div className="chips" role="group" aria-label="Network">
        <button type="button" className="chip" aria-pressed={!active} onClick={() => setNetwork(null)}>All</button>
        {networks.map(([id, label]) => <button key={id} type="button" className="chip chip--network" data-network={id} aria-pressed={active === id} onClick={() => setNetwork(active === id ? null : id)}><NetworkMark network={id} />{label}</button>)}
      </div>
      <Segmented label="View" options={MODES} value={mode} onChange={(value) => { setMode(value); setAnchor(selected); }} />
    </div>
    <section className="panel" aria-label="Calendar">
      <header className="calendar-head">
        <h2 aria-live="polite">{titleOf(mode, anchor, days)}</h2>
        <div className="calendar-nav"><Button kind="ghost" icon="left" label={`Previous ${mode}`} onClick={() => step(-1)} /><Button onClick={() => go(today)}>Today</Button><Button kind="ghost" icon="right" label={`Next ${mode}`} onClick={() => step(1)} /></div>
        <Button kind="primary" icon="plus" onClick={() => add(selected >= today ? selected : today)}>New post</Button>
      </header>
      {mode === "month" ? (narrow ? <PhoneMonth {...common} selected={selected} onSelect={setSelected} /> : <MonthGrid {...common} onWeek={(day) => { setMode("week"); go(day); }} />)
        : narrow ? <PhoneWeek {...common} /> : <WeekGrid {...common} />}
      <footer className="strip"><span>{plural(count, "post")}</span><span>{syncing ? "Updating…" : data.connected && !error ? "Up to date" : ""}</span></footer>
    </section>
    {undated.length > 0 && <section className="panel" aria-label="Drafts without a date">
      <header className="panel-head"><h2>Drafts without a date</h2></header>
      <div className="undated">{undated.map((post) => <PostButton key={post.id} post={post} detailed onOpen={(item) => setEditing({ post: item })} />)}</div>
    </section>}
    {editing && <PostEditor project={project} accounts={data.accounts} connected={data.connected} uploads={data.uploads} post={editing.post} day={editing.day} copy={editing.copy} onCopy={(post) => setEditing({ copy: post, day: today })} onSaved={saved} onChanged={() => load()} onClose={() => setEditing(null)} />}
  </div>;
}

