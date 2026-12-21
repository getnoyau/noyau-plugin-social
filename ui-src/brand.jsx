// Art direction of a project: colours, fonts, logos, tone and examples. Read from its folder, then edited here.
import { useEffect, useRef, useState } from "react";
import { noyau, withQuery } from "./bridge.js";
import { contrast, grade, inkOn, ratioText } from "./contrast.js";
import { copyText } from "./copy.js";
import { ago, plural } from "./format.js";
import { usePage } from "./kept.js";
import { Banner, Button, Field, Icon, Segmented, Skeleton } from "./ui.jsx";
import "./brand.css";

const SIDE = 320;
const GRADES = { AAA: "Any text", AA: "Any text", Large: "Large text only", Low: "Not for text" };
const SOURCES = { file: "Font file in the project", web: "Loaded from a font service" };
const BACKDROPS = [{ value: "dark", label: "On dark" }, { value: "light", label: "On light" }];
const READ_ERROR = "This image cannot be read. Choose a PNG, JPEG, WebP or SVG file.";

async function imageData(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const [width, height] = [image.naturalWidth, image.naturalHeight];
    const scale = Math.min(1, SIDE / Math.max(width, height));
    const canvas = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) });
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL("image/png"), width, height };
  } finally { URL.revokeObjectURL(url); }
}

// One part of the page: shown as is, or as a form with Save and Cancel.
// `onSave` gets what is in the form and what it held when it was opened: the page may have been read again in between.
function Section({ title, note, editLabel, values, onSave, actions, view, form }) {
  const [draft, setDraft] = useState(null);
  const opened = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try { await onSave(draft, opened.current); setDraft(null); } catch (failure) { setError(failure.message); }
    setBusy(false);
  };
  return <section className="panel" aria-label={title}>
    <header className="panel-head"><div><h2>{title}</h2>{note && <p>{note}</p>}</div>{!draft && <div className="actions">{actions}<Button icon="edit" aria-label={editLabel} onClick={() => { setError(""); opened.current = values; setDraft(values); }}>Edit</Button></div>}</header>
    {draft ? <form className="form form--inside" onSubmit={save} aria-label={editLabel} noValidate>
      {form(draft, setDraft)}
      {error && <Banner>{error}</Banner>}
      <div className="form-actions"><Button onClick={() => setDraft(null)}>Cancel</Button><Button kind="primary" type="submit" busy={busy}>Save changes</Button></div>
    </form> : view}
  </section>;
}

// Rows of a list being edited. `blank` is what Add appends.
function EditRows({ items, onChange, name, blank, addLabel, children }) {
  const patch = (index, change) => onChange(items.map((item, at) => (at === index ? { ...item, ...change } : item)));
  const up = (index) => onChange(items.map((item, at) => (at === index - 1 ? items[index] : at === index ? items[index - 1] : item)));
  return <>
    {items.length > 0 && <ul className="edit-rows">{items.map((item, index) => <li key={index} className="edit-row">
      {children(item, (change) => patch(index, change), index)}
      <div className="row-actions"><Button icon="up" label={`Move ${name(item, index)} up`} disabled={!index} onClick={() => up(index)} /><Button icon="trash" label={`Remove ${name(item, index)}`} onClick={() => onChange(items.filter((_, at) => at !== index))} /></div>
    </li>)}</ul>}
    {blank && <div><Button icon="plus" onClick={() => onChange([...items, blank])}>{addLabel}</Button></div>}
  </>;
}

function Swatch({ color, copied, onCopy }) {
  const named = color.name !== color.value;
  const checks = [["On white", "#ffffff"], ["On black", "#000000"]].map(([label, other]) => ({ label, ratio: contrast(color.value, other) }));
  return <li className="swatch">
    <button type="button" className="swatch-color" style={{ background: color.value, color: inkOn(color.value) }} onClick={() => onCopy(color.value)} aria-label={`Copy ${named ? `${color.value}, ${color.name}` : color.value}`}>
      <span className="swatch-code">{color.value.toUpperCase()}</span><Icon name={copied ? "check" : "copy"} />
    </button>
    <div className="swatch-text">{named && <strong title={color.file || undefined}>{color.name}</strong>}
      <dl>{checks.map(({ label, ratio }) => <div key={label} title={`Contrast ${ratioText(ratio)} to 1. ${GRADES[grade(ratio)]}.`}><dt>{label}</dt><dd data-grade={grade(ratio)}>{ratioText(ratio)} {grade(ratio)}</dd></div>)}</dl>
    </div>
  </li>;
}

// The groups of the documents, in their order, then the colours without one.
function groupsOf(colors) {
  const groups = [...new Set(colors.map(({ group }) => group).filter(Boolean))].map((name) => [name, colors.filter(({ group }) => group === name)]);
  const other = (kind) => colors.filter((color) => !color.group && color.kind === kind);
  return [...groups, ["Main colours", other("main")], ["Neutrals", other("neutral")]].filter(([, items]) => items.length);
}

function Colors({ colors, onSave }) {
  const [copied, setCopied] = useState("");
  const copy = (value) => setCopied(copyText(value) ? value : "");
  useEffect(() => { if (!copied) return undefined; const timer = setTimeout(() => setCopied(""), 1600); return () => clearTimeout(timer); }, [copied]);
  const groups = groupsOf(colors);
  const own = [...new Set(colors.map(({ group }) => group).filter(Boolean))];
  return <Section title="Colours" note="Press a colour to copy its code. The ratios say where it can carry text." editLabel="Edit colours" values={colors} onSave={(next, opened) => onSave({ colors: next, seen: opened.map(({ value }) => value) })}
    view={<>
      {groups.map(([label, items]) => <div key={label} className="brand-group"><h3 className="caption">{label}</h3><ul className="swatches">{items.map((color) => <Swatch key={color.value} color={color} copied={copied === color.value} onCopy={copy} />)}</ul></div>)}
      {!colors.length && <p className="panel-body note">No named colour was found in this project's brand documents or style sheets. Add yours with Edit.</p>}
      <p className="sr-only" role="status">{copied && `${copied} copied`}</p>
    </>}
    form={(items, change) => <EditRows items={items} onChange={change} name={({ name, value }) => name || value} blank={{ value: "#808080", name: "", kind: "main" }} addLabel="Add a colour">{(item, patch, index) => <div className="edit-color">
      <input type="color" aria-label={`Colour ${index + 1}`} value={/^#[0-9a-f]{6}$/i.test(item.value) ? item.value : "#808080"} onChange={(event) => patch({ value: event.target.value })} />
      <input type="text" aria-label={`Code of colour ${index + 1}`} value={item.value} maxLength={7} spellCheck="false" autoComplete="off" onChange={(event) => patch({ value: event.target.value })} />
      <input type="text" aria-label={`Name of colour ${index + 1}`} placeholder="Name" value={item.name} maxLength={60} onChange={(event) => patch({ name: event.target.value })} />
      <select aria-label={`Group of colour ${index + 1}`} value={item.group ? `group:${item.group}` : item.kind} onChange={({ target: { value } }) => patch(value.startsWith("group:") ? { group: value.slice(6) } : { kind: value, group: "" })}>{own.map((name) => <option key={name} value={`group:${name}`}>{name}</option>)}<option value="main">Main</option><option value="neutral">Neutral</option></select>
    </div>}</EditRows>} />;
}

function Fonts({ fonts, onSave }) {
  return <Section title="Fonts" note="Fonts named in the brand documents or loaded by the project." editLabel="Edit fonts" values={fonts} onSave={(next, opened) => onSave({ fonts: next, seen: opened.map(({ family }) => family) })}
    view={fonts.length ? <ul className="rows">{fonts.map((font) => <li key={font.family} className="row"><div className="row-text"><strong>{font.family}</strong><span>{[font.use, font.weights.length && `Weights ${font.weights.join(", ")}`, SOURCES[font.source]].filter(Boolean).join(" · ")}</span></div></li>)}</ul>
      : <p className="panel-body note">No font was found in this project. Add yours with Edit.</p>}
    form={(items, change) => <EditRows items={items} onChange={change} name={({ family }, index) => family || `font ${index + 1}`} blank={{ family: "", weights: [], source: null, use: "" }} addLabel="Add a font">{(item, patch, index) => <div className="form-pair">
      <input type="text" aria-label={`Name of font ${index + 1}`} placeholder="Font name" value={item.family} maxLength={60} onChange={(event) => patch({ family: event.target.value })} />
      <input type="text" aria-label={`Use of font ${index + 1}`} placeholder="Used for, such as titles" value={item.use} maxLength={80} onChange={(event) => patch({ use: event.target.value })} />
    </div>}</EditRows>} />;
}

function Logos({ project, logos, onSave, onBrand }) {
  const [backdrop, setBackdrop] = useState("dark");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const picker = useRef(null);
  const download = async (logo) => {
    setSaving(logo.id);
    setError("");
    try {
      const file = await noyau.get(withQuery("/brand/logo-file", { project, id: logo.id }));
      await noyau.download(file.data, file.name, file.type);
    } catch (failure) { setError(failure.message); }
    setSaving("");
  };
  const add = async (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const image = await imageData(file).catch(() => { throw new Error(READ_ERROR); });
      onBrand((await noyau.post("/brand/logos", { project, name: file.name, ...image })).brand);
    } catch (failure) { setError(failure.message); }
    setBusy(false);
  };
  return <Section title="Logos and avatars" note="Small copies to choose from. Download saves the original file from the project." editLabel="Edit logos" values={logos} onSave={(next, opened) => onSave({ logos: next.map(({ id, name }) => ({ id, name })), seen: opened.map(({ id }) => id) })}
    actions={<><input ref={picker} type="file" hidden accept="image/png,image/jpeg,image/webp,image/svg+xml" aria-label="Logo file" onChange={add} /><Button icon="plus" busy={busy} onClick={() => picker.current.click()}>Add</Button></>}
    view={<div className="panel-body logos-body">
      {error && <Banner>{error}</Banner>}
      {logos.length ? <><div className="toolbar"><Segmented label="Background" options={BACKDROPS} value={backdrop} onChange={setBackdrop} /></div>
        <ul className="logos">{logos.map((logo) => <li key={logo.id}><span className="logo-image" data-backdrop={backdrop}><img src={logo.data} alt={logo.name} /></span>
          <div className="logo-foot"><div className="logo-text"><strong title={logo.file || undefined}>{logo.name}</strong><span className="logo-size">{logo.width} × {logo.height}</span></div><Button icon="download" label={`Download ${logo.name}`} busy={saving === logo.id} onClick={() => download(logo)} /></div>
        </li>)}</ul></>
        : <p className="note">No logo was found in this project's folder. Add an image of yours.</p>}
    </div>}
    form={(items, change) => <EditRows items={items} onChange={change} name={({ name }, index) => name || `logo ${index + 1}`}>{(item, patch, index) => <div className="edit-logo"><span className="logo-image" data-backdrop={backdrop}><img src={item.data} alt="" /></span><input type="text" aria-label={`Name of logo ${index + 1}`} value={item.name} maxLength={80} onChange={(event) => patch({ name: event.target.value })} /></div>}</EditRows>} />;
}

// Only the fields that were changed: the others still follow the brand documents.
const changesIn = (next, opened, read = (value) => value) => Object.fromEntries(Object.keys(next).filter((name) => next[name] !== opened[name]).map((name) => [name, read(next[name], name)]));
const toLines = (value) => value.split("\n").map((line) => line.trim()).filter(Boolean);

function Writing({ tone, rules, onSave }) {
  return <Section title="Tone and writing rules" editLabel="Edit tone and rules" values={{ tone, rules: rules.join("\n") }} onSave={(next, opened) => onSave(changesIn(next, opened, (value, name) => (name === "rules" ? toLines(value) : value)))}
    view={tone || rules.length ? <div className="panel-body writing">{tone && <p className="post-body">{tone}</p>}{rules.length > 0 && <ul className="bullets">{rules.map((rule, index) => <li key={index}>{rule}</li>)}</ul>}</div>
      : <p className="panel-body note">Nothing written yet. Say how this project speaks: to whom, in which tone, with which words.</p>}
    form={(draft, change) => <>
      <Field label="Tone" hint="Who you speak to, and how.">{(props) => <textarea {...props} rows={5} maxLength={4000} value={draft.tone} onChange={(event) => change({ ...draft, tone: event.target.value })} />}</Field>
      <Field label="Rules" hint="One rule per line.">{(props) => <textarea {...props} rows={6} value={draft.rules} onChange={(event) => change({ ...draft, rules: event.target.value })} />}</Field>
    </>} />;
}

const SIDES = [["do", "Do", "check"], ["avoid", "Avoid", "close"]];
function Examples({ examples, onSave }) {
  return <Section title="Post examples" editLabel="Edit examples" values={{ do: examples.do.join("\n"), avoid: examples.avoid.join("\n") }} onSave={(next, opened) => onSave({ examples: changesIn(next, opened, toLines) })}
    view={<div className="examples">{SIDES.map(([side, label, icon]) => <div key={side} data-side={side}><h3><Icon name={icon} />{label}</h3>{examples[side].length ? <ul>{examples[side].map((line, index) => <li key={index}>{line}</li>)}</ul> : <p className="note">No example yet.</p>}</div>)}</div>}
    form={(draft, change) => <div className="form-pair">{SIDES.map(([side, label]) => <Field key={side} label={label} hint="One example per line.">{(props) => <textarea {...props} rows={7} value={draft[side]} onChange={(event) => change({ ...draft, [side]: event.target.value })} />}</Field>)}</div>} />;
}

const Documents = ({ documents }) => <section className="panel" aria-label="Brand documents">
  <header className="panel-head"><div><h2>Brand documents</h2><p>Found in the project. Change them there.</p></div></header>
  <div className="documents">{documents.map(({ file, title, text }) => <details key={file}><summary><strong>{title}</strong><span>{file}</span></summary><p className="post-body">{text}</p></details>)}</div>
</section>;

export function Brand({ project, refreshed }) {
  const [reading, setReading] = useState(false);
  const [note, setNote] = useState("");
  // The saved brand, shown at once. A project without one, one read long ago, or the button, reads the folder.
  const page = usePage(`brand/${project}`, async (show, { folder = false } = {}) => {
    const saved = folder ? null : (await noyau.get(withQuery("/brand", { project }))).brand;
    if (saved && (!show(saved) || !saved.due)) return;
    setReading(true);
    setNote("");
    try {
      const reply = await noyau.post("/brand/read", { project });
      // Edited during the reading: the saved brand holds both.
      if (!show(reply.brand)) page.load();
      setNote(reply.added ? `${plural(reply.added, "item")} added from the project.` : reply.updated ? "Updated from the project." : saved ? "" : "Nothing new in the project.");
    } finally { setReading(false); }
  }, { again: refreshed });
  const { data: brand, error, busy, load, setData: setBrand } = page;
  const read = () => load({ folder: true });
  const save = async (changes) => { setBrand((await noyau.patch("/brand", { project, ...changes })).brand); setNote(""); };

  return <div className="stack brand">
    <div className="section-head"><div><h2>Brand</h2><p role="status">{note || (brand ? `Read from the project ${ago(brand.readAt)}. Your changes are kept.` : "Colours, fonts, logos and tone of this project.")}</p></div>{brand && <div className="actions"><Button icon="refresh" busy={reading} onClick={read}>Read again</Button></div>}</div>
    {error && <Banner action={<Button busy={busy} onClick={() => (brand ? read() : load())}>Try again</Button>}>{error}</Banner>}
    {!brand && !error && <div className="panel brand-loading" aria-busy="true" aria-label="Reading the project's folder"><Skeleton width="30%" height={20} /><Skeleton height={56} /><Skeleton height={120} /></div>}
    {brand && <>
      {brand.truncated && <p className="note">This project is very large: only its first folders were read.</p>}
      <Colors colors={brand.colors} onSave={save} />
      <Fonts fonts={brand.fonts} onSave={save} />
      <Logos project={project} logos={brand.logos} onSave={save} onBrand={setBrand} />
      <Writing tone={brand.tone} rules={brand.rules} onSave={save} />
      <Examples examples={brand.examples} onSave={save} />
      {brand.documents.length > 0 && <Documents documents={brand.documents} />}
    </>}
  </div>;
}
