// Ready-made instructions for an agent of the project, shown before they are copied.
import { useState } from "react";
import { copyText } from "./copy.js";
import { FILE, instructionsFor } from "./instructions.js";
import { Button } from "./ui.jsx";

export function AgentInstructions({ accounts, onClose }) {
  const [copied, setCopied] = useState(null);
  const text = instructionsFor(accounts, new Date().toISOString().slice(0, 10));
  return <section className="panel" aria-label="Have an agent collect them">
    <header className="panel-head"><div><h2>Have an agent collect them</h2><p>Give these instructions to an agent of this project. It writes the figures to {FILE}, and this page reads them at every update.</p></div></header>
    <pre className="instructions" tabIndex={0} aria-label="Instructions for the agent">{text}</pre>
    <footer className="strip strip--actions"><span role="status">{copied === null ? "" : copied ? "Copied" : "Select the text above to copy it."}</span><Button onClick={onClose}>Close</Button><Button kind="primary" icon="copy" onClick={() => setCopied(copyText(text))}>Copy instructions</Button></footer>
  </section>;
}
