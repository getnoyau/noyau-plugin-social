// A colour to copy, with what it can carry: its contrast against white and black.
import { useEffect, useState } from "react";
import { contrast, grade, inkOn, ratioText } from "./contrast.js";
import { copyText } from "./copy.js";
import { Icon } from "./ui.jsx";

const GRADES = { AAA: "Any text", AA: "Any text", Large: "Large text only", Low: "Not for text" };

// The code just copied, for a moment, and what copies one.
export function useCopied() {
  const [copied, setCopied] = useState("");
  useEffect(() => { if (!copied) return undefined; const timer = setTimeout(() => setCopied(""), 1600); return () => clearTimeout(timer); }, [copied]);
  return [copied, (value) => setCopied(copyText(value) ? value : "")];
}

// `color.role` and `color.note` come from a design bible.
export function Swatch({ color, copied, onCopy }) {
  const named = color.name !== color.value;
  const checks = [["On white", "#ffffff"], ["On black", "#000000"]].map(([label, other]) => ({ label, ratio: contrast(color.value, other) }));
  return <li className="swatch">
    <button type="button" className="swatch-color" style={{ background: color.value, color: inkOn(color.value) }} onClick={() => onCopy(color.value)} aria-label={`Copy ${named ? `${color.value}, ${color.name}` : color.value}`}>
      <span className="swatch-code">{color.value.toUpperCase()}</span><Icon name={copied ? "check" : "copy"} />
    </button>
    <div className="swatch-text">{named && <strong title={color.file || undefined}>{color.name}</strong>}{color.role && <span className="swatch-role">{color.role}</span>}{color.note && <span className="swatch-note">{color.note}</span>}
      <dl>{checks.map(({ label, ratio }) => <div key={label} title={`Contrast ${ratioText(ratio)} to 1. ${GRADES[grade(ratio)]}.`}><dt>{label}</dt><dd data-grade={grade(ratio)}>{ratioText(ratio)} {grade(ratio)}</dd></div>)}</dl>
    </div>
  </li>;
}
