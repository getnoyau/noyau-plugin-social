// One post: written and planned here while it can change, read-only once it has left.
import { useEffect, useId, useRef, useState } from "react";
import { noyau, withQuery } from "./bridge.js";
import { dayKey, longDay, proposedTime, timeOf } from "./dates.js";
import { count } from "./format.js";
import { NetworkMark, NetworkTag } from "./network-tag.jsx";
import { mediaType, STATUS, textLength, textLimit } from "./post-rules.js";
import { Banner, Button, Field } from "./ui.jsx";

const OPTIONS = { tiktok: "inbox", title: "", visibility: "public" };
const at = (handle) => (handle ? (handle.includes("/") ? handle.replace(/^.*\//, "") : `@${handle}`) : "");
const FIELDS = ["accounts", "text", "media", "at", "consent"];

function Dialog({ label, onClose, children }) {
  const box = useRef(null);
  useEffect(() => { const node = box.current; node.showModal(); return () => node.close(); }, []);
  return <dialog ref={box} className="dialog" aria-label={label} onCancel={(event) => { event.preventDefault(); onClose(); }} onMouseDown={(event) => { if (event.target === box.current) onClose(); }}>{children}</dialog>;
}

const DialogHead = ({ title, post, onClose }) => <header className="dialog-head"><h2>{title}</h2>{post && <span className="state" data-status={post.status}>{STATUS[post.status]}</span>}<Button kind="ghost" icon="close" label="Close" onClick={onClose} /></header>;

function MediaFields({ media, onChange, error }) {
  const id = useId();
  const set = (index, change) => onChange(media.map((item, place) => (place === index ? { ...item, ...change } : item)));
  return <div className="field">
    <span className="field-label" id={id}>Files</span>
    {media.map((item, index) => <div key={index} className="media-row" role="group" aria-label={`File ${index + 1}`}>
      <input type="text" inputMode="url" aria-label="Link to the file" aria-invalid={error ? true : undefined} placeholder="https://example.com/image.jpg" value={item.url} onChange={(event) => set(index, { url: event.target.value, type: mediaType(event.target.value) })} />
      <select aria-label="Type" value={item.type} onChange={(event) => set(index, { type: event.target.value })}><option value="image">Image</option><option value="video">Video</option><option value="gif">GIF</option><option value="document">Document</option></select>
      <Button kind="ghost" icon="trash" label={`Remove file ${index + 1}`} onClick={() => onChange(media.filter((_, place) => place !== index))} />
    </div>)}
    <div><Button icon="plus" onClick={() => onChange([...media, { type: "image", url: "" }])}>{media.length ? "Add another file" : "Add a file by link"}</Button></div>
    {error ? <p className="field-error">{error}</p> : media.length > 0 && <p className="field-hint">Public links that start with https://. The networks download the files when the post goes out.</p>}
  </div>;
}

function Counters({ networks, text, hasMedia }) {
  if (!text) return null;
  return <p className="counters">{networks.map(([id, label]) => { const [used, limit] = [textLength(id, text), textLimit(id, hasMedia)]; return <span key={id} className={used > limit ? "over" : undefined}>{label} {count(used)} / {count(limit)}</span>; })}</p>;
}

function Editor({ project, accounts, connected, post, copy, day, onSaved, onChanged, onClose }) {
  const source = post || copy;
  const [id, setId] = useState(post?.id || null);
  const start = useRef(null);
  if (!start.current) {
    const time = post ? (post.at ? new Date(post.at) : null) : proposedTime(day);
    start.current = {
      chosen: source ? source.targets.map((target) => target.id).filter((item) => item && accounts.some((account) => account.id === item)) : accounts.length === 1 ? [accounts[0].id] : [],
      text: source?.text || "", media: source?.media || [], date: time ? dayKey(time) : "", time: time ? timeOf(time) : "10:00", options: { ...OPTIONS, ...source?.options }, consent: false,
    };
  }
  const [form, setForm] = useState(start.current);
  const [busy, setBusy] = useState("");
  const [failure, setFailure] = useState(null);
  const [issues, setIssues] = useState([]);
  const [asking, setAsking] = useState("");
  const set = (change) => { setForm((before) => ({ ...before, ...change })); setFailure(null); setIssues([]); setAsking(""); };
  const planned = post?.status === "scheduled";
  // An account removed from the project stays on the posts that already had it, until the user takes it off.
  const listed = [...accounts, ...(post?.targets || []).filter((target) => target.id && !accounts.some((account) => account.id === target.id))];
  const networks = [...new Map(listed.filter((account) => form.chosen.includes(account.id)).map((account) => [account.network, account.label])).entries()];
  const has = (network) => networks.some(([item]) => item === network);
  const dirty = JSON.stringify(form) !== JSON.stringify(start.current);
  const close = () => (dirty && !busy ? setAsking("discard") : onClose());
  const toggle = (account) => set({ chosen: form.chosen.includes(account) ? form.chosen.filter((item) => item !== account) : [...form.chosen, account] });

  const run = async (name, work) => {
    setBusy(name);
    setFailure(null);
    setIssues([]);
    try { await work(); } catch (error) { setFailure(error); setAsking(""); }
    setBusy("");
  };
  const body = () => {
    const time = form.date ? new Date(`${form.date}T${form.time || "10:00"}`) : null;
    return { project, text: form.text, accounts: form.chosen, media: form.media.filter(({ url }) => url.trim()), at: time && !Number.isNaN(time.getTime()) ? time.toISOString() : null, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, options: form.options, consent: form.consent };
  };
  const store = async () => {
    const reply = id ? await noyau.patch(`/posts/${id}`, body()) : await noyau.post("/posts", body());
    if (reply.post) { setId(reply.post.id); start.current = form; }
    return reply;
  };
  const save = () => run("save", async () => { const reply = await store(); if (reply.issues) setIssues(reply.issues); else onSaved(reply.post); });
  const schedule = () => run("schedule", async () => {
    const { post: draft } = await store();
    onChanged();
    const reply = await noyau.post(`/posts/${draft.id}/schedule`, { project, consent: form.consent });
    if (reply.issues) setIssues(reply.issues); else onSaved(reply.post);
  });
  const cancel = () => run("cancel", async () => { onSaved((await noyau.post(`/posts/${id}/cancel`, { project })).post); });
  const remove = () => run("delete", async () => { await noyau.delete(withQuery(`/posts/${id}`, { project })); onSaved(null); });
  // The bridge gives the message only: the field it belongs to is read from its subject.
  const fieldOf = ({ message }) => (/account first|one account|to its Zernio/.test(message) ? "accounts" : /date|time at least/.test(message) ? "at" : /link|type of each|files/i.test(message) ? "media" : /agree/.test(message) ? "consent" : "");
  const errorAt = (field) => (failure && fieldOf(failure) === field ? failure.message : undefined);
  const general = failure && !FIELDS.includes(fieldOf(failure)) ? failure.message : "";

  return <Dialog label={planned ? "Edit scheduled post" : id ? "Edit draft" : "New post"} onClose={close}>
    <DialogHead title={planned ? "Edit scheduled post" : id ? "Edit draft" : "New post"} post={post} onClose={close} />
    <div className="dialog-body">
      {general && <Banner>{general}</Banner>}
      {issues.length > 0 && <Banner><strong>{planned ? "Not changed." : "Saved as a draft, not scheduled."}</strong>{issues.map(({ label, message }, index) => <span key={index}>{label ? `${label}: ` : ""}{message}</span>)}</Banner>}
      {post?.unsure && !failure && <Banner tone="warning">Zernio has not confirmed this post yet. It may already be scheduled.</Banner>}
      <div className="field" role="group" aria-label="Accounts">
        <span className="field-label">Accounts</span>
        <div className="choices">{listed.map((account) => <button key={account.id} type="button" className="chip chip--network" data-network={account.network} aria-pressed={form.chosen.includes(account.id)} aria-label={`${at(account.handle)} on ${account.label}`} onClick={() => toggle(account.id)}><NetworkMark network={account.network} />{at(account.handle)}</button>)}</div>
        {errorAt("accounts") ? <p className="field-error">{errorAt("accounts")}</p> : connected && listed.some((account) => form.chosen.includes(account.id) && !account.linked) && <p className="field-hint">Link the account to Zernio in Accounts before you schedule.</p>}
      </div>
      <Field label="Text">{(props) => <textarea {...props} rows={4} value={form.text} onChange={(event) => set({ text: event.target.value })} />}</Field>
      <Counters networks={networks} text={form.text} hasMedia={form.media.length > 0} />
      <MediaFields media={form.media} onChange={(media) => set({ media })} error={errorAt("media")} />
      {has("youtube") && <div className="form-pair">
        <Field label="YouTube title" hint="The first line of the text if left empty">{(props) => <input {...props} type="text" maxLength={100} value={form.options.title} onChange={(event) => set({ options: { ...form.options, title: event.target.value } })} />}</Field>
        <Field label="YouTube visibility">{(props) => <select {...props} value={form.options.visibility} onChange={(event) => set({ options: { ...form.options, visibility: event.target.value } })}><option value="public">Public</option><option value="unlisted">Unlisted</option><option value="private">Private</option></select>}</Field>
      </div>}
      {has("tiktok") && <div className="field">
        <Field label="On TikTok" hint={form.options.tiktok === "inbox" ? "At the chosen time TikTok puts it in your inbox. You finish and publish it in the app." : undefined}>{(props) => <select {...props} value={form.options.tiktok} onChange={(event) => set({ options: { ...form.options, tiktok: event.target.value }, consent: false })}><option value="inbox">Send to my TikTok inbox</option><option value="public">Publish for everyone</option><option value="private">Publish for me only</option></select>}</Field>
        {form.options.tiktok !== "inbox" && <label className="check"><input type="checkbox" checked={form.consent} onChange={(event) => set({ consent: event.target.checked })} /><span>I have checked this post and agree to publish it on TikTok</span></label>}
        {errorAt("consent") && <p className="field-error">{errorAt("consent")}</p>}
      </div>}
      <div className="form-pair">
        <Field label="Date" error={errorAt("at")} hint={Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, " ")}>{(props) => <input {...props} type="date" value={form.date} onChange={(event) => set({ date: event.target.value })} />}</Field>
        <Field label="Time">{(props) => <input {...props} type="time" value={form.time} disabled={!form.date} onChange={(event) => set({ time: event.target.value })} />}</Field>
      </div>
    </div>
    <footer className="dialog-foot">
      {asking === "discard" && <><p>Discard your changes?</p><Button onClick={() => setAsking("")}>Keep editing</Button><Button kind="danger" onClick={onClose}>Discard</Button></>}
      {asking === "cancel" && <><p>Cancel this post? It will not be published.</p><Button onClick={() => setAsking("")}>Keep it</Button><Button kind="danger" busy={busy === "cancel"} onClick={cancel}>Cancel the post</Button></>}
      {asking === "delete" && <><p>Delete this draft?</p><Button onClick={() => setAsking("")}>Keep it</Button><Button kind="danger" busy={busy === "delete"} onClick={remove}>Delete draft</Button></>}
      {!asking && <>
        {planned && <Button kind="danger" disabled={Boolean(busy)} onClick={() => setAsking("cancel")}>Cancel post</Button>}
        {!planned && post && <Button kind="ghost" icon="trash" label="Delete draft" disabled={Boolean(busy)} onClick={() => setAsking("delete")} />}
        <span className="spacer" />
        {planned
          ? <Button kind="primary" busy={busy === "save"} disabled={!dirty} onClick={save}>Save changes</Button>
          : <><Button kind={connected ? "secondary" : "primary"} busy={busy === "save"} disabled={Boolean(busy)} onClick={save}>Save draft</Button>{connected && <Button kind="primary" busy={busy === "schedule"} disabled={Boolean(busy)} onClick={schedule}>Schedule</Button>}</>}
      </>}
    </footer>
  </Dialog>;
}

function fileName(url) {
  try { return decodeURIComponent(new URL(url).pathname.split("/").at(-1)) || url; } catch { return url; }
}

const RESULT = { published: "Published", failed: "Failed", cancelled: "Cancelled", publishing: "Publishing", pending: "Waiting" };

function Details({ project, post, onCopy, onSaved, onClose }) {
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const removable = !post.external && ["cancelled", "failed"].includes(post.status) && !post.targets.some(({ status }) => status === "published");
  const remove = async () => {
    setBusy(true);
    try { await noyau.delete(withQuery(`/posts/${post.id}`, { project })); onSaved(null); } catch (failure) { setError(failure.message); setBusy(false); setAsking(false); }
  };
  const open = (url) => noyau.open(url).catch((failure) => setError(failure.message));
  const time = new Date(post.at);
  return <Dialog label="Post" onClose={onClose}>
    <DialogHead title="Post" post={post} onClose={onClose} />
    <div className="dialog-body">
      {error && <Banner>{error}</Banner>}
      {post.note && <Banner tone="warning">{post.note}</Banner>}
      {post.external && <p className="note">Created in Zernio. Change or cancel it there.</p>}
      <p className="note">{longDay(dayKey(time))} at {timeOf(time)}</p>
      {post.text && <p className="post-body">{post.text}</p>}
      {post.media.length > 0 && <ul className="files">{post.media.map(({ url }) => <li key={url}><button type="button" className="link" onClick={() => open(url)}>{fileName(url)}</button></li>)}</ul>}
      <ul className="results" aria-label="Networks">{post.targets.map((target, index) => <li key={index}>
        <NetworkTag network={target.network}>{target.label}</NetworkTag><span className="result-text"><span>{at(target.handle)}</span>{target.status && <span className={target.status === "failed" ? "field-error" : "note"}>{RESULT[target.status] || ""}{target.error ? `: ${target.error}` : ""}</span>}</span>
        {target.url && <Button kind="ghost" onClick={() => open(target.url)}>View post</Button>}
      </li>)}</ul>
    </div>
    <footer className="dialog-foot">{asking
      ? <><p>Delete this post from the calendar?</p><Button onClick={() => setAsking(false)}>Keep it</Button><Button kind="danger" busy={busy} onClick={remove}>Delete</Button></>
      : <>{removable && <Button kind="ghost" icon="trash" label="Delete from the calendar" onClick={() => setAsking(true)} />}<span className="spacer" /><Button onClick={() => onCopy(post)}>Copy to a new post</Button></>}</footer>
  </Dialog>;
}

export function PostEditor(props) {
  const { post } = props;
  const editable = !post || (!post.external && ["draft", "scheduled"].includes(post.status));
  return editable ? <Editor key={post?.id || props.copy?.id || "new"} {...props} /> : <Details {...props} />;
}
