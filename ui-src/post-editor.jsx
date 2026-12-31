// One post: written and planned here while it can change, read-only once it has left.
import { useEffect, useRef, useState } from "react";
import { Dialog } from "./dialog.jsx";
import { noyau, withQuery } from "./bridge.js";
import { DateTime } from "./date-time.jsx";
import { dayKey, longDay, proposedTime, timeOf } from "./dates.js";
import { at as named, count } from "./format.js";
import { MediaFields, Picture, sendFiles } from "./media-fields.jsx";
import { NETWORKS, NETWORK_IDS } from "../lib/networks.js";
import { NetworkMark, NetworkTag } from "./network-tag.jsx";
import { ProjectFiles } from "./project-files.jsx";
import { STATUS, textLength, textLimit } from "./post-rules.js";
import { useThumbs } from "./thumbs.js";
import { Banner, Button, Field } from "./ui.jsx";

const OPTIONS = { tiktok: "inbox", title: "", visibility: "public" };
const at = (handle) => (handle ? named(handle) : "");
const KINDS = { video: "Video", carousel: "Carousel", image: "Image" };
const names = new Intl.ListFormat("en", { type: "conjunction" });
const FIELDS = ["accounts", "text", "media", "at", "consent"];

// What a post starts with: its accounts, and the networks it is only tagged with. A tag whose network now has one account becomes that account.
function placesOf(source, accounts) {
  if (!source) return { chosen: accounts.length === 1 ? [accounts[0].id] : [], tags: [], attached: [] };
  const chosen = source.targets.map(({ id }) => id).filter((id) => accounts.some((account) => account.id === id));
  const covered = new Set(accounts.filter(({ id }) => chosen.includes(id)).map(({ network }) => network));
  const loose = [...new Set(source.targets.filter(({ id, network }) => !accounts.some((account) => account.id === id) && !covered.has(network)).map(({ network }) => network))];
  const attached = loose.map((network) => accounts.filter((account) => account.network === network)).filter((found) => found.length === 1).flat();
  return { chosen: [...chosen, ...attached.map(({ id }) => id)], tags: loose.filter((network) => !attached.some((account) => account.network === network)), attached };
}

const DialogHead = ({ title, post, onClose }) => <header className="dialog-head"><h2>{title}</h2>{post && <span className="state" data-status={post.status}>{STATUS[post.status]}</span>}<Button kind="ghost" icon="close" label="Close" onClick={onClose} /></header>;

function Counters({ networks, text, hasMedia }) {
  if (!text) return null;
  return <p className="counters">{networks.map(([id, label]) => { const [used, limit] = [textLength(id, text), textLimit(id, hasMedia)]; return <span key={id} className={used > limit ? "over" : undefined}>{label} {count(used)} / {count(limit)}</span>; })}</p>;
}

function Editor({ project, accounts, connected, uploads, post, copy, day, onSaved, onChanged, onClose }) {
  const source = post || copy;
  const [id, setId] = useState(post?.id || null);
  const start = useRef(null);
  const attached = useRef([]);
  if (!start.current) {
    const places = placesOf(source, accounts);
    attached.current = places.attached;
    const time = post ? (post.at ? new Date(post.at) : null) : proposedTime(day);
    start.current = {
      chosen: places.chosen, tags: places.tags,
      text: source?.text || "", media: source?.media || [], date: time ? dayKey(time) : "", time: time ? timeOf(time) : "10:00", options: { ...OPTIONS, ...source?.options }, consent: false,
    };
  }
  const [form, setForm] = useState(start.current);
  const [busy, setBusy] = useState("");
  const [failure, setFailure] = useState(null);
  const [issues, setIssues] = useState([]);
  const [asking, setAsking] = useState("");
  const [sending, setSending] = useState([]);
  const [choosing, setChoosing] = useState(false);
  const [others, setOthers] = useState(false);
  const [sendingName, setSendingName] = useState("");
  const dropped = useRef(new Set());
  const uploading = sending.some(({ error }) => !error);
  const set = (change) => { setForm((before) => ({ ...before, ...change })); setFailure(null); setIssues([]); setAsking(""); };
  const planned = post?.status === "scheduled";
  // An account removed from the project stays on the posts that already had it, until the user takes it off.
  const listed = [...accounts, ...(post?.targets || []).filter((target) => target.id && !accounts.some((account) => account.id === target.id))];
  const networks = [...new Map(listed.filter((account) => form.chosen.includes(account.id)).map((account) => [account.network, account.label]).concat(form.tags.map((network) => [network, NETWORKS[network].label]))).entries()];
  // The networks to tag: all of them without an account, on demand when the project has accounts elsewhere.
  const untagged = NETWORK_IDS.filter((network) => !listed.some((account) => account.network === network));
  const offered = NETWORK_IDS.filter((network) => form.tags.includes(network) || start.current.tags.includes(network) || ((!listed.length || others) && untagged.includes(network)));
  const more = listed.length > 0 && !others && untagged.some((network) => !offered.includes(network));
  const late = [...new Set(listed.filter((account) => account.late && form.chosen.includes(account.id)).map(({ label }) => label))];
  const timeNotes = [late.length > 0 && `On ${names.format(late)} it goes out up to 15 minutes after this time, while Noyau is running.`, ...new Set(listed.filter(({ id, timeNote }) => timeNote && form.chosen.includes(id)).map(({ timeNote }) => timeNote))].filter(Boolean);
  const filesNote = listed.find((account) => account.filesNote && form.chosen.includes(account.id))?.filesNote || "";
  const has = (network) => networks.some(([item]) => item === network);
  const dirty = uploading || JSON.stringify(form) !== JSON.stringify(start.current);
  const close = () => (dirty && !busy ? setAsking("discard") : onClose());
  const pick = (files) => sendFiles(files, { update: setSending, add: (item) => setForm((before) => ({ ...before, media: [...before.media, item] })), dropped: dropped.current, target: { project, accounts: form.chosen } });
  const drop = (key) => { dropped.current.add(key); setSending((before) => before.filter((item) => item.key !== key)); };
  // An account takes the place of the tag of its network.
  const toggle = ({ id: account, network }) => set(form.chosen.includes(account) ? { chosen: form.chosen.filter((item) => item !== account) } : { chosen: [...form.chosen, account], tags: form.tags.filter((item) => item !== network) });
  const tag = (network) => set(form.tags.includes(network) ? { tags: form.tags.filter((item) => item !== network) } : { tags: [...form.tags, network], chosen: form.chosen.filter((item) => listed.find((account) => account.id === item)?.network !== network) });

  const run = async (name, work) => {
    setBusy(name);
    setFailure(null);
    setIssues([]);
    try { await work(); } catch (error) { setFailure(error); setAsking(""); }
    setBusy("");
  };
  const body = (media = form.media) => {
    const time = form.date ? new Date(`${form.date}T${form.time || "10:00"}`) : null;
    return { project, text: form.text, accounts: form.chosen, networks: form.tags, media: media.filter(({ url, file }) => file || url.trim()), at: time && !Number.isNaN(time.getTime()) ? time.toISOString() : null, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, options: form.options, consent: form.consent };
  };
  const store = async (media) => {
    const reply = id ? await noyau.patch(`/posts/${id}`, body(media)) : await noyau.post("/posts", body(media));
    if (reply.post) { setId(reply.post.id); start.current = { ...form, media: media || form.media }; }
    return reply;
  };
  // The project's files get their public address only when the post is about to leave. One already sent is not sent twice.
  const send = async () => {
    const media = [...form.media];
    try {
      for (const [index, item] of media.entries()) {
        if (item.url || !item.file) continue;
        setSendingName(item.name);
        const { media: sent } = await noyau.post("/media", { project, accounts: form.chosen, projectFile: item.file });
        media[index] = { ...sent, name: item.name, thumb: item.thumb };
      }
    } finally { setSendingName(""); setForm((before) => ({ ...before, media })); }
    return media;
  };
  const done = (reply) => { if (reply.issues) setIssues(reply.issues); else onSaved(reply.post); };
  const save = () => run("save", async () => { const reply = await store(); done(reply.unsent ? await store(await send()) : reply); });
  const schedule = () => run("schedule", async () => {
    const { post: draft } = await store();
    onChanged();
    const ask = () => noyau.post(`/posts/${draft.id}/schedule`, { project, consent: form.consent });
    const reply = await ask();
    if (!reply.unsent) { done(reply); return; }
    await noyau.patch(`/posts/${draft.id}`, body(await send()));
    done(await ask());
  });
  const cancel = () => run("cancel", async () => { onSaved((await noyau.post(`/posts/${id}/cancel`, { project })).post); });
  const remove = () => run("delete", async () => { await noyau.delete(withQuery(`/posts/${id}`, { project })); onSaved(null); });
  // The bridge gives the message only: the field it belongs to is read from its subject.
  const fieldOf = ({ message }) => (/one account|no account yet|to its account in|cannot publish on|different services/.test(message) ? "accounts" : /date|time at least/.test(message) ? "at" : /link|type of each|can hold|this file|stores files|the file/i.test(message) ? "media" : /agree/.test(message) ? "consent" : "");
  const errorAt = (field) => (failure && fieldOf(failure) === field ? failure.message : undefined);
  const general = failure && !FIELDS.includes(fieldOf(failure)) ? failure.message : "";

  return <Dialog label={planned ? "Edit scheduled post" : id ? "Edit draft" : "New post"} onClose={close}>
    <DialogHead title={planned ? "Edit scheduled post" : id ? "Edit draft" : "New post"} post={post} onClose={close} />
    <div className="dialog-body">
      {general && <Banner>{general}</Banner>}
      {issues.length > 0 && <Banner><strong>{planned ? "Not changed." : "Saved as a draft, not scheduled."}</strong>{issues.map(({ label, message }, index) => <span key={index}>{label ? `${label}: ` : ""}{message}</span>)}</Banner>}
      {post?.unsure && !failure && <Banner tone="warning">{post.service || "The service"} has not confirmed this post yet. It may already be scheduled.</Banner>}
      {post?.note && !failure && <Banner tone="warning">{post.note}</Banner>}
      {post?.isThere !== null && post?.isThere !== undefined && !post.note && <p className="note">{post.isThere ? `${post.service} has this post and will publish it, even when this computer is off.` : `${post.service} does not have this post yet. Until then, Noyau must be running for it to go out.`}</p>}
      <div className="field" role="group" aria-label={listed.length ? "Accounts" : "Networks"}>
        <span className="field-label">{listed.length ? "Accounts" : "Networks"}</span>
        <div className="choices">{listed.map((account) => <button key={account.id} type="button" className="chip chip--network" data-network={account.network} aria-pressed={form.chosen.includes(account.id)} aria-label={`${at(account.handle)} on ${account.label}`} onClick={() => toggle(account)}><NetworkMark network={account.network} />{at(account.handle)}</button>)}
          {offered.map((network) => <button key={network} type="button" className="chip chip--network" data-network={network} aria-pressed={form.tags.includes(network)} aria-label={listed.length ? `${NETWORKS[network].label}, no account chosen` : undefined} onClick={() => tag(network)}><NetworkMark network={network} />{NETWORKS[network].label}</button>)}
          {more && <Button kind="ghost" icon="plus" onClick={() => setOthers(true)}>Other networks</Button>}
        </div>
        {errorAt("accounts") ? <p className="field-error">{errorAt("accounts")}</p> : form.tags.length || !listed.length ? <p className="field-hint">{form.tags.length ? `${names.format(form.tags.map((network) => NETWORKS[network].label))}: this post stays a draft until you ${form.tags.some((network) => listed.some((account) => account.network === network)) ? "choose" : "add"} ${form.tags.length > 1 ? "their accounts" : "its account"}.` : "Choose where you plan to publish. The post stays a draft until this project has a connected account."}</p>
          : attached.current.some(({ id: account }) => form.chosen.includes(account)) ? <p className="field-hint">{names.format(attached.current.map(({ handle, label }) => `${at(handle)} on ${label}`))} chosen from the networks of this draft.</p>
          : connected && listed.some((account) => form.chosen.includes(account.id) && !account.linked) && <p className="field-hint">Link the account to a connected service in Accounts before you schedule.</p>}
      </div>
      <Field label="Text">{(props) => <textarea {...props} rows={4} value={form.text} onChange={(event) => set({ text: event.target.value })} />}</Field>
      <Counters networks={networks} text={form.text} hasMedia={form.media.length > 0 || sending.length > 0} />
      <MediaFields project={project} media={form.media} sending={sending} uploads={uploads && !filesNote} filesNote={filesNote} error={errorAt("media")} onChange={(media) => set({ media })} onPick={pick} onDrop={drop} onProject={() => setChoosing(true)} />
      {has("youtube") && <div className="form-pair">
        <Field label="YouTube title" hint="The first line of the text if left empty">{(props) => <input {...props} type="text" maxLength={100} value={form.options.title} onChange={(event) => set({ options: { ...form.options, title: event.target.value } })} />}</Field>
        <Field label="YouTube visibility">{(props) => <select {...props} value={form.options.visibility} onChange={(event) => set({ options: { ...form.options, visibility: event.target.value } })}><option value="public">Public</option><option value="unlisted">Unlisted</option><option value="private">Private</option></select>}</Field>
      </div>}
      {has("tiktok") && <div className="field">
        <Field label="On TikTok" hint={form.options.tiktok === "inbox" ? "At the chosen time TikTok puts it in your inbox. You finish and publish it in the app." : undefined}>{(props) => <select {...props} value={form.options.tiktok} onChange={(event) => set({ options: { ...form.options, tiktok: event.target.value }, consent: false })}><option value="inbox">Send to my TikTok inbox</option><option value="public">Publish for everyone</option><option value="private">Publish for me only</option></select>}</Field>
        {form.options.tiktok !== "inbox" && <label className="check"><input type="checkbox" checked={form.consent} onChange={(event) => set({ consent: event.target.checked })} /><span>I have checked this post and agree to publish it on TikTok</span></label>}
        {errorAt("consent") && <p className="field-error">{errorAt("consent")}</p>}
      </div>}
      <DateTime date={form.date} time={form.time} error={errorAt("at")} note={timeNotes.join(" ")} onChange={set} />
    </div>
    {choosing && <ProjectFiles project={project} onClose={() => setChoosing(false)} onChoose={(item) => { setForm((before) => ({ ...before, media: [...before.media, item] })); setFailure(null); setIssues([]); setChoosing(false); }} />}
    <footer className="dialog-foot">
      {sendingName && <p role="status">Sending {sendingName}…</p>}
      {asking === "discard" && <><p>Discard your changes?</p><Button onClick={() => setAsking("")}>Keep editing</Button><Button kind="danger" onClick={onClose}>Discard</Button></>}
      {asking === "cancel" && <><p>Cancel this post? It will not be published.</p><Button onClick={() => setAsking("")}>Keep it</Button><Button kind="danger" busy={busy === "cancel"} onClick={cancel}>Cancel the post</Button></>}
      {asking === "delete" && <><p>Delete this draft?</p><Button onClick={() => setAsking("")}>Keep it</Button><Button kind="danger" busy={busy === "delete"} onClick={remove}>Delete draft</Button></>}
      {!asking && <>
        {planned && <Button kind="danger" disabled={Boolean(busy)} onClick={() => setAsking("cancel")}>Cancel post</Button>}
        {!planned && post && <Button kind="ghost" icon="trash" label="Delete draft" disabled={Boolean(busy)} onClick={() => setAsking("delete")} />}
        <span className="spacer" />
        {planned
          ? <Button kind="primary" busy={busy === "save"} disabled={!dirty || uploading} onClick={save}>Save changes</Button>
          : <><Button kind={connected ? "secondary" : "primary"} busy={busy === "save"} disabled={Boolean(busy) || uploading} onClick={save}>Save draft</Button>{connected && <Button kind="primary" busy={busy === "schedule"} disabled={Boolean(busy) || uploading} onClick={schedule}>Schedule</Button>}</>}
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
  const thumbs = useThumbs(project, post.media.map(({ thumb }) => thumb));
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
      {post.agents ? <p className="note">{post.status === "automatic" ? `${post.automation ? `Published by “${post.automation}”, an automation` : "Published by an automation"} of this project. Change or stop it there.` : "Read from the file of this project's agents."}</p> : post.external && <p className="note">Created in {post.service}. Change or cancel it there.</p>}
      <p className="note">{longDay(dayKey(time))} at {timeOf(time)}</p>
      {post.text && <p className="post-body">{post.text}</p>}
      {post.agents && KINDS[post.format] && <p className="note">{KINDS[post.format]}</p>}
      {post.media.length > 0 && <ul className="files">{post.media.map(({ url, name, type, thumb }, index) => <li key={index}><Picture src={thumbs.get(thumb)} kind={type} />{url ? <button type="button" className="link" onClick={() => open(url)}>{name || fileName(url)}</button> : <span>{name}</span>}</li>)}</ul>}
      <ul className="results" aria-label="Networks">{post.targets.map((target, index) => <li key={index}>
        <NetworkTag network={target.network}>{target.label}</NetworkTag><span className="result-text"><span>{at(target.handle)}</span>{target.status && <span className={target.status === "failed" ? "field-error" : "note"}>{RESULT[target.status] || ""}{target.error ? `: ${target.error}` : ""}</span>}</span>
        {target.url && <Button kind="ghost" onClick={() => open(target.url)}>View post</Button>}
      </li>)}</ul>
    </div>
    <footer className="dialog-foot">{asking
      ? <><p>Delete this post from the calendar?</p><Button onClick={() => setAsking(false)}>Keep it</Button><Button kind="danger" busy={busy} onClick={remove}>Delete</Button></>
      : <>{removable && <Button kind="ghost" icon="trash" label="Delete from the calendar" onClick={() => setAsking(true)} />}<span className="spacer" />{post.link && <Button onClick={() => open(post.link)}>Open link</Button>}<Button onClick={() => onCopy(post)}>Copy to a new post</Button></>}</footer>
  </Dialog>;
}

export function PostEditor(props) {
  const { post } = props;
  const editable = !post || (!post.external && ["draft", "scheduled"].includes(post.status));
  return editable ? <Editor key={post?.id || props.copy?.id || "new"} {...props} /> : <Details {...props} />;
}
