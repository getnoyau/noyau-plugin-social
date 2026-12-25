// Small controls that follow Noyau's design tokens and control heights.
import { useId } from "react";
import { directionOf } from "./format.js";

const ICONS = {
  refresh: "M20 11a8 8 0 0 0-14.3-4L3 9.5M3 4.5v5h5M4 13a8 8 0 0 0 14.3 4l2.7-2.5M21 19.5v-5h-5",
  plus: "M12 5v14M5 12h14",
  edit: "M4 20h4L19 9l-4-4L4 16v4M13.5 6.5l4 4",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M20 20l-4-4",
  download: "M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14",
  up: "M12 19V5M6 11l6-6 6 6",
  down: "M12 5v14M6 13l6 6 6-6",
  left: "M15 5l-7 7 7 7",
  right: "M9 5l7 7-7 7",
  close: "M6 6l12 12M18 6 6 18",
  auto: "M13 3 5 13.5h6L10 21l8-10.5h-6z",
  check: "M5 12.5l4.5 4.5L19 7.5",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5l3 2",
  calendar: "M5 6h14v14H5zM5 10.5h14M9 3.5V7M15 3.5V7",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15 9.2v.01",
  video: "M4 6h11v12H4zM15 10.5l5-3v9l-5-3",
  folder: "M3.5 6h6l2 2.5h9V19h-17z",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  album: "M8 8h12v12H8zM16 8V4H4v12h4",
  grid: "M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16",
  lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  play: "M8 5l11 7-11 7z",
  copy: "M9 9h11v11H9zM5.5 15H4V4h11v1.5",
  bulb: "M9 17h6M10 20.5h4M12 3.5a6 6 0 0 0-3.5 10.9V17h7v-2.6A6 6 0 0 0 12 3.5",
  external: "M13 5h6v6M19 5l-8.5 8.5M16 14v5H5V8h5",
  alert: "M12 4 2.8 20h18.4L12 4M12 10v4M12 17v.01",
};

export const Icon = ({ name, size = 16 }) => <svg className="icon" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[name]} /></svg>;

export function Button({ kind = "secondary", icon, busy = false, disabled = false, children, label, ...props }) {
  return <button type="button" className={`btn btn--${kind}${children ? "" : " btn--icon"}`} aria-label={label} title={label} aria-busy={busy || undefined} disabled={busy || disabled} {...props}>
    {icon && <span className={busy ? "spin" : "btn-icon"}><Icon name={icon} /></span>}{children}
  </button>;
}

export function Segmented({ label, options, value, onChange }) {
  const move = (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = (options.findIndex((option) => option.value === value) + step + options.length) % options.length;
    onChange(options[index].value);
    event.currentTarget.children[index].focus();
  };
  return <div className="segmented" role="radiogroup" aria-label={label} onKeyDown={move}>
    {options.map((option) => <button key={option.value} type="button" role="radio" aria-checked={option.value === value} tabIndex={option.value === value ? 0 : -1} onClick={() => onChange(option.value)}>{option.label}</button>)}
  </div>;
}

export function Field({ label, hint, error, children }) {
  const id = useId();
  const note = error || hint;
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": note ? `${id}-note` : undefined })}
    {note && <p id={`${id}-note`} className={error ? "field-error" : "field-hint"}>{note}</p>}
  </div>;
}

export const Banner = ({ tone = "error", children, action }) => <div className={`banner banner--${tone}`} role={tone === "error" ? "alert" : "status"}><Icon name="alert" /><div className="banner-text">{children}</div>{action}</div>;

export const Empty = ({ title, children, action }) => <div className="empty"><h2>{title}</h2><p>{children}</p>{action}</div>;

export const Skeleton = ({ height = 14, width = "100%" }) => <span className="skeleton" style={{ height, width }} />;

// Change against the compared day: colour, arrow and sign all say the direction.
export function Delta({ change, format, note }) {
  if (!change) return <span className="delta delta--none" title="No earlier snapshot to compare with yet.">No earlier figure</span>;
  const text = format(change);
  const tone = directionOf(text);
  return <span className={`delta delta--${tone}`} title={note}>{tone !== "flat" && <Icon name={tone} size={12} />}{text}</span>;
}

const TICKS = 48;
export const TickBar = ({ share }) => <div className="ticks" aria-hidden="true">{Array.from({ length: TICKS }, (_, index) => <i key={index} className={index < Math.max(1, Math.round(share * TICKS)) ? "on" : ""} />)}</div>;
