// Says that the accounts come from the project's agents, until the user changes them, and when the file they write is old or cannot be used.
import { plural } from "./format.js";
import { Banner } from "./ui.jsx";

const DAY = 86_400_000;

export function AgentsNotice({ agents, added }) {
  const line = added ? <p className="note">These accounts come from the project's agents.</p> : null;
  if (!agents || (!agents.error && !agents.old)) return line;
  const days = Math.floor((Date.now() - agents.updatedAt) / DAY);
  return <>{line}<Banner tone="warning">{agents.error || `The figures from your agents are ${plural(days, "day")} old. Ask them to update ${agents.file}.`}</Banner></>;
}
