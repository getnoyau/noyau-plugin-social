// Files of a post: picked on the device and sent to the service that publishes, chosen in the project's shared files, or added by public link.
import { useId, useRef } from "react";
import { noyau } from "./bridge.js";
import { fileSize } from "./format.js";
import { mediaType } from "./post-rules.js";
import { keepThumb, previewOf, useThumbs } from "./thumbs.js";
import { Button, Icon } from "./ui.jsx";

const ACCEPT = "image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm";
let counter = 0;

export function Picture({ src, kind, size = 16 }) {
  return <span className="picture">{src ? <img src={src} alt="" draggable={false} /> : <Icon name={kind === "video" ? "video" : "image"} size={size} />}</span>;
}

// Sends picked files one after the other. `update` changes the list of files being sent, `add` receives each finished one.
export async function sendFiles(files, { update, add, dropped, target }) {
  const items = files.map((file) => ({ key: ++counter, file, name: file.name, kind: file.type.startsWith("video/") ? "video" : "image", progress: 0, error: "" }));
  update((before) => [...before.filter(({ error }) => !error), ...items]);
  const change = (key, values) => update((before) => before.map((item) => (item.key === key ? { ...item, ...values } : item)));
  for (const { key, file } of items) {
    if (dropped.has(key)) continue;
    try {
      const preview = await previewOf(file);
      change(key, { preview });
      const sent = await noyau.upload(file, (progress) => change(key, { progress: progress * 0.6 }));
      change(key, { progress: 0.7 });
      const { media } = await noyau.post("/media", { ...target, file: sent.id, preview });
      keepThumb(media.thumb, preview);
      update((before) => before.filter((item) => item.key !== key));
      // Removed from the list while it was being sent: the user no longer wants it.
      if (!dropped.has(key)) add(media);
    } catch (error) { change(key, { error: error.message }); }
  }
}

const Row = ({ label, src, kind, name, note, error, progress, onRemove }) => <div className="file-row" role="group" aria-label={label}>
  <Picture src={src} kind={kind} />
  <div className="file-text"><span className="file-name">{name}</span>{error ? <span className="field-error">{error}</span> : progress === undefined ? <span className="field-hint">{note}</span> : <progress aria-label={`Sending ${name}`} max="1" value={progress} />}</div>
  <Button kind="ghost" icon="trash" label={`Remove ${name}`} onClick={onRemove} />
</div>;

export function MediaFields({ project, media, sending, uploads, filesNote, error, onChange, onPick, onDrop, onProject }) {
  const id = useId();
  const input = useRef(null);
  const thumbs = useThumbs(project, media.map(({ thumb }) => thumb));
  const set = (index, change) => onChange(media.map((item, place) => (place === index ? { ...item, ...change } : item)));
  const remove = (index) => onChange(media.filter((_, place) => place !== index));
  return <div className="field" role="group" aria-labelledby={id}>
    <span className="field-label" id={id}>Files</span>
    {(media.length > 0 || sending.length > 0) && <div className="file-list">
      {media.map((item, index) => (item.name
        ? <Row key={index} label={`File ${index + 1}`} src={thumbs.get(item.thumb)} kind={item.type} name={item.name} note={[fileSize(item.size), item.file && !item.url && "From the project"].filter(Boolean).join(" · ")} onRemove={() => remove(index)} />
        : <div key={index} className="media-row" role="group" aria-label={`File ${index + 1}`}>
          <input type="text" inputMode="url" aria-label="Link to the file" aria-invalid={error ? true : undefined} placeholder="https://example.com/image.jpg" value={item.url} onChange={(event) => set(index, { url: event.target.value, type: mediaType(event.target.value), thumb: undefined })} />
          <select aria-label="Type" value={item.type} onChange={(event) => set(index, { type: event.target.value })}><option value="image">Image</option><option value="video">Video</option><option value="gif">GIF</option><option value="document">Document</option></select>
          <Button kind="ghost" icon="trash" label={`Remove file ${index + 1}`} onClick={() => remove(index)} />
        </div>))}
      {sending.map((item) => <Row key={`sending-${item.key}`} label={item.name} src={item.preview} kind={item.kind} name={item.name} error={item.error} progress={item.progress} onRemove={() => onDrop(item.key)} />)}
    </div>}
    <div className="file-actions">
      <input ref={input} type="file" accept={ACCEPT} multiple hidden aria-label="Photos and videos" onChange={(event) => { const files = [...event.target.files]; event.target.value = ""; if (files.length) onPick(files); }} />
      <Button icon="image" disabled={!uploads} onClick={() => input.current.click()}>Choose photos or videos</Button>
      <Button icon="folder" onClick={onProject}>From the project</Button>
      <Button kind="ghost" icon="link" onClick={() => onChange([...media, { type: "image", url: "" }])}>Add by link</Button>
    </div>
    {error ? <p className="field-error">{error}</p> : filesNote ? <p className="field-hint">{filesNote}</p> : !uploads ? <p className="field-hint">Connect a service to add files from this device. Files of the project can be added now.</p> : media.some(({ name }) => !name) ? <p className="field-hint">Public links that start with https://. The networks download the files when the post goes out.</p> : !media.length && !sending.length && <p className="field-hint">Images up to 20 MB, videos up to 100 MB.</p>}
  </div>;
}
