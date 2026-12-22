// What a link from Noyau's voice assistant asks the page to show: { link, params: { tab, project, metric, network, date, from, to, days } }.
import { METRICS } from "../lib/metrics.js";

export const TAB_IDS = ["overview", "calendar", "preview", "brand", "audit", "trends", "accounts", "connections"];
// The page behind each link of the manifest; "tab" names its page in its params. Noyau before the link id sends params only.
const LINK_TABS = { calendar: "calendar", figures: "overview" };
const ALIASES = { impressions: "views", twitter: "x" };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// null when the item is not a link (a notification names "project/post" instead). Unknown values are left out, never guessed.
export function linkOf(item, { projects = [], networks = [] } = {}) {
  const params = item && typeof item === "object" && item.params && typeof item.params === "object" ? item.params : null;
  if (!params) return null;
  const word = (value) => { const text = String(value ?? "").trim().toLowerCase(); return ALIASES[text] || text; };
  const metric = METRICS.some(([id]) => id === word(params.metric)) ? word(params.metric) : null;
  const days = Number(params.days);
  const network = networks.find(({ id, label }) => id === word(params.network) || label.toLowerCase() === word(params.network))?.id || null;
  const date = DATE.test(params.date || "") ? params.date : null;
  const tab = TAB_IDS.includes(word(params.tab)) ? word(params.tab) : LINK_TABS[item.link] || (date ? "calendar" : "overview");
  return {
    ...(typeof item.link === "string" ? { link: item.link } : {}),
    tab, metric, network, date,
    project: projects.some(({ id }) => id === params.project) ? params.project : null,
    // "The last 7 days": compared with 7 days before, on a chart of 7 days.
    ...(Number.isInteger(days) && days > 0 ? { compare: days <= 7 ? 7 : 30, range: days <= 7 ? 7 : days <= 30 ? 30 : 90 } : {}),
  };
}
