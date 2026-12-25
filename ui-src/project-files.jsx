// Chooses an image or a video in the project's shared files: the ones of its Files page and those its agents left there.
import { useEffect, useRef, useState } from "react";
import { noyau } from "./bridge.js";
import { Dialog } from "./dialog.jsx";
import { fileSize } from "./format.js";
import { keepThumb } from "./thumbs.js";
import { Banner, Button, Icon, Skeleton } from "./ui.jsx";

const SEARCH_MS = 250;
const AT_ONCE = 4;
const PREVIEW_MAX = 200_000;
const cache = new Map();
const waiting = [];
let running = 0;

function next() {
  while (running < AT_ONCE && waiting.length) {
    running += 1;
    waiting.shift()().finally(() => { running -= 1; next(); });
  }
}
const isVideo = ({ type }) => type.startsWith("video/");
// A small image of a file, read once: from Noyau for an image, drawn by the browser for a video. null when there is none.
function previewOf(project, file) {
  const key = JSON.stringify([project, file.name, file.updatedAt]);
  if (!cache.has(key)) cache.set(key, new Promise((resolve) => {
    waiting.push(() => (isVideo(file) ? noyau.videoStill(project, file.name) : noyau.post("/project-files/thumb", { project, name: file.name }).then(({ data }) => data)).then(resolve, () => { cache.delete(key); resolve(null); }));
    next();
  }));
  return cache.get(key);
}

function Choice({ project, file, busy, disabled, onChoose }) {
  const [src, setSrc] = useState(null);
  const node = useRef(null);
  // Only what is on screen is read.
  useEffect(() => {
    let active = true;
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      seen.disconnect();
      previewOf(project, file).then((image) => { if (active) setSrc(image); });
    }, { rootMargin: "200px" });
    seen.observe(node.current);
    return () => { active = false; seen.disconnect(); };
  }, [project, file]);
  const name = file.name.split("/").at(-1);
  const kind = isVideo(file) ? "Video" : "Image";
  return <li><button ref={node} type="button" className="choice" aria-label={[name, kind, file.tooLarge ? "too large" : fileSize(file.size)].join(", ")} aria-busy={busy || undefined} disabled={disabled || file.tooLarge} title={file.name} onClick={() => onChoose(file)}>
    <span className="choice-image">{src ? <img src={src} alt="" draggable={false} /> : <Icon name={isVideo(file) ? "video" : "image"} size={24} />}{src && isVideo(file) && <span className="choice-kind"><Icon name="play" size={12} /></span>}</span>
    <span className="choice-name">{name}</span>
    <span className={file.tooLarge ? "field-error" : "field-hint"}>{file.tooLarge ? `Too large: ${isVideo(file) ? "100" : "20"} MB at most` : busy ? "Adding…" : fileSize(file.size)}</span>
  </button></li>;
}

export function ProjectFiles({ project, onChoose, onClose }) {
  const [search, setSearch] = useState("");
  const [asked, setAsked] = useState("");
  const [files, setFiles] = useState(null);
  const [offset, setOffset] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [again, setAgain] = useState(0);
  const turn = useRef(0);
  useEffect(() => { const timer = setTimeout(() => setAsked(search.trim()), SEARCH_MS); return () => clearTimeout(timer); }, [search]);
  // An answer to an earlier search is dropped.
  const read = async (from) => {
    const mine = ++turn.current;
    setError("");
    try {
      const page = await noyau.post("/project-files", { project, search: asked, offset: from });
      if (mine !== turn.current) return;
      setFiles((before) => (from ? [...before, ...page.files.filter(({ name }) => !before.some((file) => file.name === name))] : page.files));
      setOffset(page.next);
    } catch (failure) { if (mine === turn.current) setError(failure.message); }
  };
  useEffect(() => { read(0); return () => { turn.current += 1; }; }, [project, asked, again]);
  const choose = async (file) => {
    setBusy(file.name);
    setError("");
    try {
      const preview = await previewOf(project, file);
      const { media } = await noyau.post("/project-files/choose", { project, name: file.name, preview: preview && preview.length <= PREVIEW_MAX ? preview : null });
      keepThumb(media.thumb, preview);
      onChoose(media);
    } catch (failure) { setError(failure.message); setBusy(""); }
  };
  const more = async () => { setBusy("more"); await read(offset); setBusy(""); };
  return <Dialog label="Files of the project" onClose={onClose}>
    <header className="dialog-head"><h2>Files of the project</h2><Button kind="ghost" icon="close" label="Close" onClick={onClose} /></header>
    <div className="dialog-body">
      <input type="text" enterKeyHint="search" autoComplete="off" aria-label="Search the files" placeholder="Search by name" maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)} />
      {error && <Banner action={!busy && <Button onClick={() => setAgain((before) => before + 1)}>Try again</Button>}>{error}</Banner>}
      {!files ? !error && <div className="choices-grid" aria-busy="true" aria-label="Reading the files">{[1, 2, 3].map((index) => <Skeleton key={index} height={150} />)}</div>
        : files.length ? <ul className="choices-grid" aria-label="Images and videos">{files.map((file) => <Choice key={file.name} project={project} file={file} busy={busy === file.name} disabled={Boolean(busy)} onChoose={choose} />)}</ul>
        : <p className="note">{asked ? `No image or video named “${asked}”.` : "No image or video in this project's files yet. Add some in Files, or ask an agent of the project to put them there."}</p>}
      {files && offset !== null && <div><Button busy={busy === "more"} disabled={Boolean(busy)} onClick={more}>Show more</Button></div>}
    </div>
  </Dialog>;
}
