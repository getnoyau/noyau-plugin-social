// The design bible of a project: docs/design-bible.md as a sheet of colours, fonts, characters and images. Read only: it is changed in the file.
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { InstructionsPanel } from "./agent-instructions.jsx";
import { forgetImages, LARGE, SMALL, useBibleImage } from "./bible-images.js";
import { noyau, withQuery } from "./bridge.js";
import { Dialog } from "./dialog.jsx";
import { ago, plural } from "./format.js";
import { BIBLE_INSTRUCTIONS } from "./instructions.js";
import { usePage } from "./kept.js";
import { Swatch, useCopied } from "./swatch.jsx";
import { Banner, Button, Empty, Icon, Skeleton } from "./ui.jsx";
import "./design-bible.css";

const PROBLEMS = {
  missing: "No file there.", refused: "Outside the project, hidden, or a web address.", "too-large": "Over 8 MB, or over 96 MB with the others.",
  "not-an-image": "Not a PNG, JPEG, WebP, AVIF, GIF or SVG image.", "too-many": "Past the 60 images that are shown.",
};
const SIDES = { do: "check", avoid: "close" };
const isSide = ({ kind }) => kind in SIDES;

const Sheet = createContext(null);

function Picture({ image }) {
  const { project, reading, sizes, open } = useContext(Sheet);
  const { width, height } = sizes[image.source];
  const drawn = useBibleImage(project, image.source, SMALL, reading);
  return <li><button type="button" className="bible-image" aria-label={`Enlarge ${image.caption || "image"}`} onClick={() => open(image.source)}>
    <span className="bible-frame">{drawn?.data ? <img src={drawn.data} alt="" width={width} height={height} /> : drawn ? <span className="bible-unread">{drawn.error}</span> : <Skeleton height="100%" />}</span>
    {image.caption && <span className="bible-caption">{image.caption}</span>}
  </button></li>;
}

function Pictures({ images }) {
  const { sizes } = useContext(Sheet);
  const shown = images.filter(({ source }) => sizes[source] && !sizes[source].problem);
  return shown.length ? <ul className="bible-images" data-alone={shown.length === 1 || undefined}>{shown.map((image, index) => <Picture key={`${image.source} ${index}`} image={image} />)}</ul> : null;
}

function Swatches({ colors }) {
  const { copied, copy } = useContext(Sheet);
  return <div className="bible-swatches"><ul className="swatches">{colors.map((color, index) => <Swatch key={`${color.value} ${index}`} color={color} copied={copied === color.value} onCopy={copy} />)}</ul></div>;
}

const Fonts = ({ fonts }) => <ul className="bible-fonts">{fonts.map((font) => <li key={font.family}><strong>{font.family}</strong><span>{font.weights}</span><p>{font.role}{font.note && <span className="note">{font.role ? " " : ""}{font.note}</span>}</p></li>)}</ul>;

const Table = ({ head, rows }) => <div className="table-wrap" tabIndex={0} role="region" aria-label={head.filter(Boolean).join(", ")}><table className="bible-table"><thead><tr>{head.map((cell, index) => <th key={index}>{cell}</th>)}</tr></thead><tbody>{rows.map((row, at) => <tr key={at}>{row.map((cell, index) => <td key={index}>{cell}</td>)}</tr>)}</tbody></table></div>;

function Block({ block }) {
  if (block.type === "text") return <p className="bible-text">{block.text}</p>;
  if (block.type === "list") return <ul className="bullets bible-list">{block.items.map((item, index) => <li key={index}>{item}</li>)}</ul>;
  if (block.type === "images") return <Pictures images={block.images} />;
  if (block.type === "colors") return <Swatches colors={block.colors} />;
  return block.type === "fonts" ? <Fonts fonts={block.fonts} /> : <Table head={block.head} rows={block.rows} />;
}

// What to do beside what to avoid; their images need the whole width, under both.
function Sides({ sections }) {
  const images = sections.flatMap(({ blocks }) => blocks.filter(({ type }) => type === "images").flatMap((block) => block.images));
  return <>
    <div className="bible-sides">{sections.map(({ title, kind, blocks }) => <div key={title} data-side={kind}><h4><Icon name={SIDES[kind]} />{title}</h4>{blocks.filter(({ type }) => type !== "images").map((block, index) => <Block key={index} block={block} />)}</div>)}</div>
    {images.length > 0 && <Pictures images={images} />}
  </>;
}

// The parts of a section, with neighbouring "do" and "don't" as one.
function Parts({ sections, Heading = "h3" }) {
  const parts = [];
  for (const section of sections) {
    if (isSide(section) && Array.isArray(parts.at(-1))) parts.at(-1).push(section);
    else parts.push(isSide(section) ? [section] : section);
  }
  return parts.map((part, index) => (Array.isArray(part) ? <Sides key={index} sections={part} />
    : <div key={index} className="bible-part"><Heading className="caption">{part.title}</Heading>{part.blocks.map((block, at) => <Block key={at} block={block} />)}<Parts sections={part.sections} Heading="h4" /></div>));
}

const Panel = ({ id, section, lead }) => <section id={id} className="panel" aria-label={section.title}>
  <header className="panel-head"><div>{lead && <span className="caption">{lead}</span>}<h2>{section.title}</h2></div></header>
  <div className="bible-body">{section.blocks.map((block, index) => <Block key={index} block={block} />)}<Parts sections={section.sections} /></div>
</section>;

// One panel a section; each character has its own.
const panelsOf = (sections) => sections.flatMap((section) => (section.kind !== "characters" ? [{ section }] : [
  ...(section.blocks.length || !section.sections.length ? [{ section: { ...section, sections: [] } }] : []),
  ...section.sections.map((character) => ({ section: character, lead: section.title })),
])).map((panel, index) => ({ ...panel, id: `bible-${index}` }));

const imagesIn = ({ blocks = [], sections = [] }) => [...blocks.flatMap((block) => (block.type === "images" ? block.images : [])), ...sections.flatMap(imagesIn)];

function Viewer({ images, at, onMove, onClose }) {
  const { project, reading } = useContext(Sheet);
  const { source, caption } = images[at];
  const small = useBibleImage(project, source, SMALL, reading);
  const large = useBibleImage(project, source, LARGE, reading);
  const data = large?.data || small?.data;
  const go = (step) => onMove((at + step + images.length) % images.length);
  const label = caption || "Image";
  return <Dialog wide label={label} onClose={onClose} onKeyDown={(event) => { const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]; if (step) go(step); }}>
    <header className="dialog-head"><h2>{label}</h2><Button kind="ghost" icon="close" label="Close" onClick={onClose} /></header>
    <div className="bible-view" aria-busy={!large || undefined}>{data ? <img src={data} alt={label} /> : large?.error ? <Banner>{large.error}</Banner> : <Skeleton height="100%" />}</div>
    {images.length > 1 && <footer className="dialog-foot"><p role="status">{at + 1} of {images.length}</p><Button icon="left" label="Previous image" onClick={() => go(-1)} /><Button icon="right" label="Next image" onClick={() => go(1)} /></footer>}
  </Dialog>;
}

export function DesignBible({ project, refreshed }) {
  const [reading, setReading] = useState(0);
  const { data: bible, error, busy, load } = usePage(`bible/${project}`, async (show) => { show((await noyau.get(withQuery("/design-bible", { project }))).bible); }, { again: refreshed });
  const [copied, copy] = useCopied();
  const [viewed, setViewed] = useState(null);
  const seen = useRef(refreshed);
  const again = () => { forgetImages(project); setReading((before) => before + 1); load(); };
  useEffect(() => { if (seen.current !== refreshed) { seen.current = refreshed; forgetImages(project); setReading((before) => before + 1); } }, [refreshed, project]);

  const failed = error && <Banner action={<Button busy={busy} onClick={again}>Try again</Button>}>{error}</Banner>;
  if (!bible) return failed || <div className="panel brand-loading" aria-busy="true" aria-label="Reading the design bible"><Skeleton width="30%" height={20} /><Skeleton height={56} /><Skeleton height={120} /></div>;
  if (!bible.found) {
    return <div className="stack">
      {failed}
      <Empty title="No design bible yet" action={<Button icon="refresh" busy={busy} onClick={again}>Read again</Button>}>Noyau shows here the colours, fonts, characters and key images written in {bible.file}, in the project's folder.</Empty>
      <InstructionsPanel title="Have an agent write it" note={`Give these instructions to an agent of this project. It writes ${bible.file}, and this page shows it.`} text={BIBLE_INSTRUCTIONS} />
    </div>;
  }
  const { images: sizes } = bible;
  const panels = panelsOf(bible.sections);
  const images = [...new Map(imagesIn({ blocks: bible.intro, sections: bible.sections }).filter(({ source }) => sizes[source] && !sizes[source].problem).map((image) => [image.source, image])).values()];
  const problems = Object.entries(sizes).filter(([, { problem }]) => problem);
  const at = images.findIndex(({ source }) => source === viewed);
  return <Sheet.Provider value={{ project, reading, sizes, copied, copy, open: setViewed }}>
    <div className="stack bible">
      <div className="section-head"><div><h2>{bible.title || "Design bible"}</h2><p>{bible.file}, changed {ago(Date.parse(bible.updatedAt))}. Change it there.</p></div><div className="actions"><Button icon="refresh" busy={busy} onClick={again}>Read again</Button></div></div>
      {failed}
      {bible.intro.map((block, index) => <Block key={index} block={block} />)}
      {bible.truncated && <Banner tone="warning">This document is over 60,000 characters: the end is not shown.</Banner>}
      {problems.length > 0 && <section className="panel" aria-label="Images not shown"><header className="panel-head"><div><h2>{plural(problems.length, "image")} not shown</h2><p>Correct the path or the file, then read again.</p></div></header><ul className="rows">{problems.map(([source, { problem }]) => <li key={source} className="row"><div className="row-text"><strong>{source}</strong><span>{PROBLEMS[problem]}</span></div></li>)}</ul></section>}
      {panels.length > 2 && <nav className="chips" aria-label="Parts of the design bible">{panels.map(({ id, section }) => <button key={id} type="button" className="chip" onClick={() => document.getElementById(id).scrollIntoView({ block: "start" })}>{section.title}</button>)}</nav>}
      {panels.length ? panels.map((panel) => <Panel key={panel.id} {...panel} />) : <Empty title="Nothing to show yet">{bible.file} has no part with something under it. A part starts with a heading such as “## Palette”.</Empty>}
      <p className="sr-only" role="status">{copied && `${copied} copied`}</p>
      {at >= 0 && <Viewer images={images} at={at} onMove={(index) => setViewed(images[index].source)} onClose={() => setViewed(null)} />}
    </div>
  </Sheet.Provider>;
}
