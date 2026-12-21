// Publishing calendar: week and month, one tag per network, and the editor of a post.
import { useEffect, useState } from "react";
import { noyau, withQuery } from "./bridge.js";
import { dateOf, dayKey, daysOf, longDay, move, timeOf, titleOf, weekday, windowOf } from "./dates.js";
import { at, plural } from "./format.js";
import { useChoice, usePage } from "./kept.js";
import { NetworkFilter, severalOf } from "./network-filter.jsx";
import { NetworkMark } from "./network-tag.jsx";
import { PostEditor } from "./post-editor.jsx";
import { STATUS } from "./post-rules.js";
import { Banner, Button, Empty, Icon, Segmented, Skeleton } from "./ui.jsx";

const MODES = [{ value: "week", label: "Week" }, { value: "month", label: "Month" }, { value: "list", label: "List" }];
const CELL_POSTS = 3;
const SYNC_MS = 60_000;
const NARROW = "(max-width: 759px)";
const STATUS_ICON = { published: "check", failed: "alert", cancelled: "close", draft: "edit", publishing: "refresh", approval: "clock", automatic: "auto" };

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
const summaryOf = (post) => post.text.replace(/\s+/g, " ").trim() || (post.media.length ? plural(post.media.length, "file") : "Post without text");
const stateOf = (post) => (post.unsure ? "Not confirmed" : STATUS[post.status]);

// `several`: the networks whose accounts have to be told apart.
function PostButton({ post, several, detailed = false, onOpen }) {
  const networks = networksOf(post);
  const time = post.at ? timeOf(new Date(post.at)) : null;
  const handles = post.targets.filter(({ network, handle }) => handle && several.has(network)).map(({ handle }) => at(handle)).join(", ");
  const icon = post.unsure ? "alert" : STATUS_ICON[post.status];
  return <button type="button" className={`post${detailed ? " post--detailed" : ""}`} data-status={post.unsure ? "unsure" : post.status} data-network={networks[0]?.id}
    aria-label={[time, summaryOf(post), networks.map(({ label }) => label).join(" and "), handles, stateOf(post)].filter(Boolean).join(", ")} onClick={() => onOpen(post)}>
    <span className="post-head">{networks.length ? networks.map(({ id }) => <NetworkMark key={id} network={id} />) : <span className="mark" />}{time && <time>{time}</time>}{icon && <span className="post-state"><Icon name={icon} size={12} /></span>}</span>
    <span className="post-text">{summaryOf(post)}</span>
    {detailed && handles && <span className="post-status">{handles}</span>}
    {detailed && (post.status !== "scheduled" || post.unsure) && <span className="post-status">{stateOf(post)}</span>}
  </button>;
}

const AddButton = ({ day, onAdd }) => <Button kind="ghost" icon="plus" label={`New post on ${longDay(day)}`} onClick={() => onAdd(day)} />;

function MonthGrid({ days, anchor, today, byDay, several, onOpen, onAdd, onWeek }) {
  return <div className="month">
    <div className="month-head" aria-hidden="true">{days.slice(0, 7).map((day) => <span key={day}>{weekday(day)}</span>)}</div>
    <ul className="month-days">{days.map((day) => {
      const posts = byDay.get(day) || [];
      const shown = posts.length > CELL_POSTS ? posts.slice(0, CELL_POSTS - 1) : posts;
      return <li key={day} className="cell" aria-label={longDay(day)} data-outside={day.slice(0, 7) !== anchor.slice(0, 7) || undefined} data-today={day === today || undefined}>
        <div className="cell-head"><span className="cell-day">{dateOf(day).getDate()}</span>{day >= today && <AddButton day={day} onAdd={onAdd} />}</div>
        {shown.map((post) => <PostButton key={post.id} post={post} several={several} onOpen={onOpen} />)}
        {posts.length > shown.length && <button type="button" className="more" onClick={() => onWeek(day)}>{posts.length - shown.length} more</button>}
      </li>;
    })}</ul>
  </div>;
}

function WeekGrid({ days, today, byDay, several, onOpen, onAdd }) {
  return <ul className="week">{days.map((day) => <li key={day} className="week-day" aria-label={longDay(day)} data-today={day === today || undefined}>
    <div className="cell-head"><span className="week-name">{weekday(day)}</span><span className="cell-day">{dateOf(day).getDate()}</span>{day >= today && <AddButton day={day} onAdd={onAdd} />}</div>
    {(byDay.get(day) || []).map((post) => <PostButton key={post.id} post={post} several={several} detailed onOpen={onOpen} />)}
  </li>)}</ul>;
}

// On a phone the month shows marks only; the posts of the chosen day are listed below.
function PhoneMonth({ days, anchor, today, byDay, several, selected, onSelect, onOpen, onAdd }) {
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
    <DayList day={selected} today={today} posts={posts} several={several} onOpen={onOpen} onAdd={onAdd} />
  </>;
}

const DayList = ({ day, today, posts, several, onOpen, onAdd }) => <section className="day" aria-label={longDay(day)} data-today={day === today || undefined}>
  <header className="day-head"><h3>{longDay(day)}</h3>{day >= today && <AddButton day={day} onAdd={onAdd} />}</header>
  {posts.length ? posts.map((post) => <PostButton key={post.id} post={post} several={several} detailed onOpen={onOpen} />) : <p className="note">No posts</p>}
</section>;

// The days of the month that have posts, one after the other.
function MonthList({ days, byDay, anchor, ...props }) {
  const busy = days.filter((day) => byDay.get(day)?.length);
  return busy.length ? <div className="agenda">{busy.map((day) => <DayList key={day} day={day} posts={byDay.get(day)} {...props} />)}</div>
    : <p className="panel-body note">Nothing planned in {titleOf("list", anchor, days)}. Use the arrows to see another month.</p>;
}

const PhoneWeek = ({ days, byDay, ...props }) => <div className="agenda">{days.map((day) => <DayList key={day} day={day} posts={byDay.get(day) || []} {...props} />)}</div>;

export function Calendar({ project, refreshed, item, onOpen }) {
  const narrow = useNarrow();
  const today = dayKey(new Date());
  const [mode, setMode] = useChoice(`calendar/${project}/mode`, "month");
  // No day chosen is today, also when Social stays open past midnight.
  const [place, setPlace] = useChoice(`calendar/${project}/place`, {});
  const anchor = place.anchor || today;
  const selected = place.selected || today;
  const put = (nextAnchor, nextSelected) => setPlace({ anchor: nextAnchor === today ? null : nextAnchor, selected: nextSelected === today ? null : nextSelected });
  const setSelected = (day) => put(anchor, day);
  const [network, setNetwork] = useChoice(`calendar/${project}/network`, null);
  const [editing, setEditing] = useState(null);
  const [missing, setMissing] = useState("");
  const days = daysOf(mode, anchor);
  const { from, to } = windowOf(days);

  // The saved calendar first, with the outside posts already known, then the states read again from the services.
  const { data, error, busy: syncing, load } = usePage(`calendar/${project}/${from}/${to}`, async (show, { quick = true } = {}) => {
    const query = { project, from, to };
    if (quick) { const saved = await noyau.get(withQuery("/calendar", query)); show((before) => ({ ...saved, posts: before ? [...saved.posts.filter(({ external }) => !external), ...before.posts.filter(({ external }) => external)] : saved.posts }));  }
    const { error: late, ...fresh } = await noyau.post("/calendar/sync", query);
    show(fresh);
    return late;
  }, { group: `calendar/${project}`, again: refreshed });
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === "visible") load({ quick: false }); }, SYNC_MS);
    return () => clearInterval(timer);
  }, [load]);

  const go = (day) => put(day, day);
  // A post opened from a notification.
  useEffect(() => {
    if (!item) return;
    if (item.date) { go(item.date); return; }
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

  const failed = error && <Banner action={<Button busy={syncing} onClick={() => load()}>Try again</Button>}>{error}</Banner>;
  if (!data) return failed || <div className="stack" aria-busy="true" aria-label="Reading the calendar"><Skeleton width="50%" height={32} /><Skeleton height={420} /></div>;
  if (!data.accounts.length && !data.posts.length && !data.undated.length) return <>{failed}<Empty title="No accounts yet" action={<Button kind="primary" onClick={() => onOpen("accounts")}>Add accounts</Button>}>Add this project's social accounts to plan posts for them.</Empty></>;
  const all = [...data.posts, ...data.undated];
  const networks = [...new Map([...data.accounts.map((account) => [account.network, account.label]), ...all.flatMap((post) => post.targets.map((target) => [target.network, target.label]))]).entries()].map(([id, label]) => ({ id, label }));
  const active = [...networks, ...data.accounts].some(({ id }) => id === network) ? network : null;
  const one = data.accounts.find(({ id }) => id === active);
  const matches = (post) => !active || post.targets.some((target) => (one ? target.id === one.id || (target.network === one.network && target.handle?.toLowerCase() === one.handle.toLowerCase()) : target.network === active));
  const byDay = new Map();
  for (const post of data.posts.filter(matches)) { const day = dayKey(new Date(post.at)); byDay.set(day, [...(byDay.get(day) || []), post]); }
  const undated = data.undated.filter(matches);
  const count = data.posts.filter((post) => matches(post) && (mode === "week" || dayKey(new Date(post.at)).slice(0, 7) === anchor.slice(0, 7))).length;
  const unit = mode === "week" ? "week" : "month";
  const several = severalOf(data.accounts);
  const common = { days, anchor, today, byDay, several, onOpen: (post) => setEditing({ post }), onAdd: add };

  return <div className="stack">
    {missing && <Banner action={<Button onClick={() => setMissing("")}>Close</Button>}>{missing}</Banner>}
    {failed}
    {!data.connected && <Banner tone="warning" action={<Button onClick={() => onOpen("connections")}>Connect a service</Button>}>You can write drafts now. Connect a service to schedule them.</Banner>}
    <div className="toolbar">
      <NetworkFilter tagged networks={networks} accounts={data.accounts} value={active} onChange={(id) => setNetwork(active === id ? null : id)} />
      <Segmented label="View" options={MODES} value={mode} onChange={(value) => { setMode(value); put(selected, selected); }} />
    </div>
    <section className="panel" aria-label="Calendar">
      <header className="calendar-head">
        <h2 aria-live="polite">{titleOf(mode, anchor, days)}</h2>
        <div className="calendar-nav"><Button kind="ghost" icon="left" label={`Previous ${unit}`} onClick={() => step(-1)} /><Button onClick={() => go(today)}>Today</Button><Button kind="ghost" icon="right" label={`Next ${unit}`} onClick={() => step(1)} /></div>
        <Button kind="primary" icon="plus" onClick={() => add(selected >= today ? selected : today)}>New post</Button>
      </header>
      {mode === "list" ? <MonthList {...common} /> : mode === "month" ? (narrow ? <PhoneMonth {...common} selected={selected} onSelect={setSelected} /> : <MonthGrid {...common} onWeek={(day) => { setMode("week"); go(day); }} />)
        : narrow ? <PhoneWeek {...common} /> : <WeekGrid {...common} />}
      <footer className="strip"><span>{plural(count, "post")}</span><span>{syncing ? "Updating…" : data.connected && !error ? "Up to date" : ""}</span></footer>
    </section>
    {undated.length > 0 && <section className="panel" aria-label="Drafts without a date">
      <header className="panel-head"><h2>Drafts without a date</h2></header>
      <div className="undated">{undated.map((post) => <PostButton key={post.id} post={post} several={several} detailed onOpen={(item) => setEditing({ post: item })} />)}</div>
    </section>}
    {editing && <PostEditor project={project} accounts={data.accounts} connected={data.connected} uploads={data.uploads} post={editing.post} day={editing.day} copy={editing.copy} onCopy={(post) => setEditing({ copy: post, day: today })} onSaved={saved} onChanged={() => load()} onClose={() => setEditing(null)} />}
  </div>;
}

