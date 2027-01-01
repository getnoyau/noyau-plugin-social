// Preview of an Instagram, Facebook or TikTok profile: as it is now, and with the planned posts above. Dragging a planned post exchanges times.
import { useEffect, useRef, useState } from "react";
import { noyau, withQuery } from "./bridge.js";
import { dayKey, longDay, tileDay, timeOf } from "./dates.js";
import { ago, count, plural } from "./format.js";
import { useChoice, usePage } from "./kept.js";
import { NetworkMark } from "./network-tag.jsx";
import { arrange, canMove, changedTimes, orderOf, shift } from "./order.js";
import { PostEditor } from "./post-editor.jsx";
import { useThumbs } from "./thumbs.js";
import { Banner, Button, Empty, Icon, Segmented, Skeleton } from "./ui.jsx";

const COLUMNS = 3;
const SHOWN = 12;
const HOLD_MS = 350;
const SLOP = 6;
const STEPS = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLUMNS, ArrowDown: COLUMNS };
const VIEWS = [{ value: "current", label: "Current" }, { value: "draft", label: "Draft" }];
const KIND_ICON = { video: "play", album: "album" };
const line = (text) => text.replace(/\s+/g, " ").trim();
const dayOf = (at) => dayKey(new Date(at));

function Tile({ post, src, loading, planned, moved, dragging, ...props }) {
  const text = line(post.text);
  const when = post.at ? `${longDay(dayOf(post.at))}${planned ? ` at ${timeOf(new Date(post.at))}` : ""}` : "";
  const label = [planned ? (post.status === "draft" ? "Draft" : "Planned") : "Published", when, text || "No text"].filter(Boolean).join(", ");
  return <button type="button" className="tile" data-planned={planned || undefined} data-moved={moved || undefined} data-dragging={dragging || undefined} aria-label={label} {...props}>
    {src ? <img src={src} alt="" draggable={false} /> : loading ? <span className="skeleton tile-wait" /> : <span className="tile-text">{text || <Icon name={post.kind === "video" ? "video" : "image"} size={20} />}</span>}
    {KIND_ICON[post.kind] && <span className="tile-kind"><Icon name={KIND_ICON[post.kind]} size={14} /></span>}
    {planned && <span className="tile-date"><span>{tileDay(dayOf(post.at))}</span>{!canMove(post) ? <Icon name="lock" size={12} /> : post.status === "draft" ? <Icon name="edit" size={12} /> : <Icon name="clock" size={12} />}</span>}
  </button>;
}

// Mouse: drag at once. Touch: press and hold, so the page still scrolls.
function useDrag(grid, { onMove, onEnd }) {
  const [dragged, setDragged] = useState(null);
  const state = useRef(null);
  const actions = useRef(null);
  actions.current = { onMove, onEnd };
  useEffect(() => {
    const node = grid.current;
    if (!node) return undefined;
    const block = (event) => { if (state.current?.active) event.preventDefault(); };
    const begin = () => { const item = state.current; if (!item) return; item.active = true; setDragged(item.id); };
    const down = (event) => {
      const id = event.target.closest("[data-move]")?.dataset.move;
      if (!id || event.button) return;
      const touch = event.pointerType !== "mouse";
      state.current = { id, x: event.clientX, y: event.clientY, touch, active: false, timer: touch ? setTimeout(begin, HOLD_MS) : null };
    };
    const move = (event) => {
      const item = state.current;
      if (!item) return;
      if (!item.active) {
        if (Math.hypot(event.clientX - item.x, event.clientY - item.y) < SLOP) return;
        if (item.touch) { clearTimeout(item.timer); state.current = null; return; }
        begin();
      }
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-move]")?.dataset.move;
      if (target && target !== item.id) actions.current.onMove(item.id, target);
    };
    const end = () => {
      const item = state.current;
      if (!item) return;
      clearTimeout(item.timer);
      state.current = null;
      setDragged(null);
      if (item.active) { node.dataset.dropped = "1"; setTimeout(() => { delete node.dataset.dropped; }, 0); actions.current.onEnd(item.id); }
    };
    const noMenu = (event) => { if (state.current?.touch) event.preventDefault(); };
    node.addEventListener("pointerdown", down);
    node.addEventListener("touchmove", block, { passive: false });
    node.addEventListener("contextmenu", noMenu);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      clearTimeout(state.current?.timer);
      node.removeEventListener("pointerdown", down);
      node.removeEventListener("touchmove", block);
      node.removeEventListener("contextmenu", noMenu);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, [grid]);
  return dragged;
}

function Head({ account, avatar, title, note }) {
  const facts = [[account.posts, "posts"], [account.followers, "followers"]].filter(([value]) => value !== null);
  return <>
    <header className="profile-title"><h3>{title}</h3><span className="note">{note}</span></header>
    <div className="profile-head" data-network={account.network}>
      <span className="avatar">{avatar ? <img src={avatar} alt="" /> : account.handle.slice(0, 1).toUpperCase()}</span>
      <div className="profile-name"><strong>{account.handle}</strong>{account.name && <span>{account.name}</span>}</div>
      {facts.length > 0 && <dl>{facts.map(([value, label]) => <div key={label}><dd>{count(value)}</dd><dt>{label}</dt></div>)}</dl>}
    </div>
  </>;
}

const image = (thumbs, post) => ({ src: thumbs.get(post.thumb), loading: Boolean(post.thumb) && !thumbs.has(post.thumb) });

// Closes the last row, so that the grid keeps its edge.
const Gaps = ({ count: shown }) => Array.from({ length: (COLUMNS - (shown % COLUMNS)) % COLUMNS }, (_, index) => <span key={`gap-${index}`} className="tile-gap" aria-hidden="true" />);

const PAGES = { accounts: "Open Accounts", connections: "Open Connections" };

function Current({ data, thumbs, all, onOpen, onPage }) {
  const { account, current } = data;
  return <section className="panel profile" aria-label="Current profile">
    <Head account={account} avatar={thumbs.get(account.avatar)} title="Current" note={data.readAt ? `Read ${ago(data.readAt)}` : ""} />
    {current.length > 0
      ? <div className="tiles">{current.slice(0, all ? undefined : SHOWN).map((post) => <Tile key={post.id} post={post} {...image(thumbs, post)} disabled={!post.url} onClick={() => onOpen(post.url)} />)}<Gaps count={all ? current.length : Math.min(SHOWN, current.length)} /></div>
      : account.missing
        ? <div className="profile-empty"><p className="note">{account.missing.text}</p>{PAGES[account.missing.action] && <Button onClick={() => onPage(account.missing.action)}>{PAGES[account.missing.action]}</Button>}</div>
        : <p className="profile-empty note">{data.readAt ? "No post on this profile yet." : "The posts of this profile have not been read yet."}</p>}
  </section>;
}

function Draft({ data, thumbs, all, order, setOrder, say, onEdit, onPlan }) {
  const { account, planned, current } = data;
  const grid = useRef(null);
  const focus = useRef(null);
  const shown = arrange(planned, order);
  const ids = shown.filter(canMove).map(({ id }) => id);
  const times = new Map(planned.map(({ id, at }) => [id, at]));
  const told = (id, list) => { const post = arrange(planned, list).find((item) => item.id === id); if (post) say(`Moved to ${longDay(dayOf(post.at))} at ${timeOf(new Date(post.at))}`); };
  const put = (id, target) => { const next = shift(ids, id, target); setOrder(next); return next; };
  const dragged = useDrag(grid, { onMove: put, onEnd: (id) => told(id, ids) });
  // A moved tile may lose the focus when the browser puts it elsewhere in the grid.
  useEffect(() => { if (focus.current) grid.current.querySelector(`[data-move="${CSS.escape(focus.current)}"]`)?.focus(); focus.current = null; });
  const keys = (event) => {
    const id = event.target.dataset.move;
    if (!event.shiftKey || !STEPS[event.key] || !id) return;
    event.preventDefault();
    const target = ids[Math.min(ids.length - 1, Math.max(0, ids.indexOf(id) + STEPS[event.key]))];
    focus.current = id;
    told(id, put(id, target));
  };
  const rest = all ? current : current.slice(0, Math.max(SHOWN - planned.length, COLUMNS));
  return <section className="panel profile" aria-label="Draft profile">
    <Head account={account} avatar={thumbs.get(account.avatar)} title="Draft" note={planned.length ? plural(planned.length, "planned post") : ""} />
    {!planned.length && <div className="profile-empty"><p className="note">No planned post for this account. Drafts with a date count too.</p><Button icon="plus" onClick={onPlan}>New post</Button></div>}
    <div className="tiles" ref={grid} onKeyDown={keys} data-sorting={dragged || undefined}>
      {shown.map((post) => <Tile key={post.id} post={post} {...image(thumbs, post)} planned moved={times.get(post.id) !== post.at} dragging={dragged === post.id} data-move={canMove(post) ? post.id : undefined} title={canMove(post) ? undefined : `This post cannot be moved here: ${post.external ? `it was created in ${post.service}` : "it is not confirmed yet"}.`}
        onClick={() => { if (!grid.current.dataset.dropped) onEdit(planned.find(({ id }) => id === post.id)); }} />)}
      {rest.map((post) => <Tile key={post.id} post={post} {...image(thumbs, post)} disabled />)}
      <Gaps count={shown.length + rest.length} />
    </div>
  </section>;
}

function useWide() {
  const query = "(min-width: 900px)";
  const [wide, setWide] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const change = () => setWide(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  return wide;
}

function Profile({ project, account, accounts, refreshed, onError, onPage }) {
  const wide = useWide();
  const { data, error, busy: syncing, load, stop, setData, setError } = usePage(`profile/${project}/${account}`, async (show) => {
    show(await noyau.get(withQuery("/profile", { project, account })));
    const fresh = await noyau.post("/profile/sync", { project, account });
    show(fresh);
    return fresh.error;
  }, { again: refreshed });
  useEffect(() => { onError(error); }, [error, onError]);
  const [view, setView] = useChoice(`preview/${project}/view`, "draft");
  const [order, setOrder] = useState(null);
  const [all, setAll] = useState(false);
  const [saving, setSaving] = useState("");
  const [said, setSaid] = useState("");
  const [editing, setEditing] = useState(null);
  const thumbs = useThumbs(project, data ? [data.account.avatar, ...data.planned.map(({ thumb }) => thumb), ...data.current.map(({ thumb }) => thumb)] : []);

  if (!data && error) return <div><Button busy={syncing} onClick={() => load()}>Try again</Button></div>;
  if (!data) return <div className="panel profile" aria-busy="true" aria-label="Reading the profile"><div className="tiles">{Array.from({ length: 6 }, (_, index) => <span key={index} className="skeleton tile-wait" />)}</div></div>;
  const changes = changedTimes(data.planned, order);
  const shared = changes.filter(({ targets }) => targets.length > 1).length;
  const save = async () => {
    stop();
    for (const [index, { id, at }] of changes.entries()) {
      setSaving(`Saving ${index + 1} of ${changes.length}…`);
      let failure = null;
      try { const reply = await noyau.post(`/posts/${id}/move`, { project, at }); if (reply.issues) failure = reply.issues[0].message; } catch (error) { failure = error.message; }
      if (failure) { setSaving(""); setOrder(null); await load(); setError(`${index ? `${index} of ${changes.length} posts were moved. ` : "Nothing was moved. "}${failure}`); return; }
    }
    setSaving("");
    setSaid(`${plural(changes.length, "post")} moved in the calendar`);
    // Shown at once; the answer of the service follows.
    setData((before) => ({ ...before, planned: arrange(before.planned, order) }));
    setOrder(null);
    load();
  };
  const common = { data, thumbs, all };
  const more = data.current.length + data.planned.length > SHOWN;
  return <div className="stack">
    {!wide && <div className="toolbar"><Segmented label="Version" options={VIEWS} value={view} onChange={setView} /></div>}
    <div className="profiles">
      {(wide || view === "current") && <Current {...common} onPage={onPage} onOpen={(url) => noyau.open(url).catch((failure) => setError(failure.message))} />}
      {(wide || view === "draft") && <Draft {...common} order={order} setOrder={setOrder} say={setSaid} onEdit={(post) => setEditing({ post })} onPlan={() => setEditing({ day: dayKey(new Date()) })} />}
    </div>
    <p className="visually-hidden" aria-live="polite">{said}</p>
    {changes.length > 0
      ? <div className="panel save-bar" role="region" aria-label="Changes"><p><strong>{plural(changes.length, "post")} will change time.</strong>{shared > 0 && <span> {shared === 1 ? "One also goes" : `${shared} also go`} to other networks and will move there too.</span>}</p><Button disabled={Boolean(saving)} onClick={() => setOrder(null)}>Undo</Button><Button kind="primary" busy={Boolean(saving)} onClick={save}>{saving || "Save to calendar"}</Button></div>
      : <div className="profile-foot"><span className="note">{syncing ? "Updating…" : orderOf(data.planned).length > 1 && (wide || view === "draft") ? (wide ? "Drag a planned post to change its place, or press Shift and an arrow key." : "Press and hold a planned post, then drag it to change its place.") : ""}</span>{more && <Button kind="ghost" onClick={() => setAll(!all)}>{all ? "Show less" : "Show all posts"}</Button>}</div>}
    {editing && <PostEditor project={project} accounts={accounts} connected={data.connected} uploads={data.uploads} post={editing.post} day={editing.day} copy={editing.copy} onCopy={(post) => setEditing({ copy: post, day: dayKey(new Date()) })} onSaved={() => { setEditing(null); setOrder(null); load(); }} onChanged={() => load()} onClose={() => setEditing(null)} />}
  </div>;
}

export function ProfilePreview({ project, refreshed, onOpen }) {
  const { data: list, error: listError, busy, load } = usePage(`profiles/${project}`, async (show) => { show(await noyau.get(withQuery("/profiles", { project }))); }, { again: refreshed });
  const [chosen, setChosen] = useChoice(`preview/${project}/account`, "");
  const [profileError, setProfileError] = useState("");
  const failed = listError && <Banner action={<Button busy={busy} onClick={() => load()}>Try again</Button>}>{listError}</Banner>;
  if (!list) return failed || <div className="stack" aria-busy="true" aria-label="Reading the accounts"><Skeleton width="50%" height={32} /><Skeleton height={420} /></div>;
  if (!list.accounts.length) return <>{failed}<Empty title="No profile to preview" action={<Button kind="primary" onClick={() => onOpen("accounts")}>Add accounts</Button>}>Add an Instagram, Facebook or TikTok account to see its profile with your planned posts.</Empty></>;
  const account = list.accounts.find(({ id }) => id === chosen) || list.accounts.find(({ posts }) => posts) || list.accounts.find(({ linked }) => linked) || list.accounts[0];
  return <div className="stack">
    <div className="section-head"><div><h2>Preview</h2><p>The profile as it is now, and with the posts you planned.</p></div></div>
    {failed || (profileError && <Banner>{profileError}</Banner>)}
    {list.accounts.length > 1 && <div className="chips" role="group" aria-label="Account">{list.accounts.map((item) => <button key={item.id} type="button" className="chip chip--network" data-network={item.network} aria-pressed={item.id === account.id} aria-label={`@${item.handle} on ${item.label}`} onClick={() => setChosen(item.id)}><NetworkMark network={item.network} />@{item.handle}</button>)}</div>}
    <Profile key={account.id} project={project} account={account.id} accounts={list.all} refreshed={refreshed} onError={setProfileError} onPage={onOpen} />
  </div>;
}
