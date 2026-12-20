// Says when the file written by the project's agents is old or cannot be used. Nothing when all is well.
import { plural } from "./format.js";
import { Banner } from "./ui.jsx";

const DAY = 86_400_000;

export function AgentsNotice({ agents }) {
  if (!agents || (!agents.error && !agents.old)) return null;
  const days = Math.floor((Date.now() - agents.updatedAt) / DAY);
  return <Banner tone="warning">{agents.error || `The figures from your agents${agents.source ? ` (${agents.source})` : ""} are ${plural(days, "day")} old. Ask them to update ${agents.file}.`}</Banner>;
}
