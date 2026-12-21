// Figures the project's own agents already collect: the JSON file they write for this plugin in the project's folder.
// README, "Figures from your agents", describes it. The file is not trusted: only what is checked here is kept.
import { line } from "./insights.js";
import { NETWORK_IDS, readHandle } from "./networks.js";
import { addDays, dayOf } from "./stats.js";

export const AGENTS = "agents";
export const AGENTS_LABEL = "From your agents";
export const FRESH_DAYS = 3;
const FILE = ".noyau/plugins/noyau-social.json";
const VERSION = 1;
const ACCOUNTS_MAX = 200;
const DAYS_MAX = 400;
const POSTS_MAX = 2000;
const PLANNED_MAX = 500;
// As far ahead as a post written here: a launch plan weeks away shows without being written again every day.
const PLANNED_AHEAD_MS = 366 * 86_400_000;
const LINK_MAX = 500;
const DAILY = ["followers", "views", "reach", "likes", "comments", "shares", "saves"];
const OF_A_POST = DAILY.slice(1);
const MEDIA = ["video", "carousel", "image", "text"];

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const figures = (input, names) => Object.fromEntries(names.filter((name) => Number.isSafeInteger(input[name]) && input[name] >= 0).map((name) => [name, input[name]]));

function accountOf(input) {
  if (!isObject(input) || !NETWORK_IDS.includes(input.network) || typeof input.handle !== "string") return null;
  const handle = readHandle(input.network, input.handle);
  return handle ? { network: input.network, handle } : null;
}

function daysOf(input, today) {
  if (!isObject(input)) return new Map();
  const real = (date) => /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today && !Number.isNaN(Date.parse(date)) && dayOf(Date.parse(date)) === date;
  return new Map(Object.keys(input).filter((date) => real(date) && isObject(input[date])).sort().slice(-DAYS_MAX)
    .map((date) => [date, figures(input[date], DAILY)]).filter(([, values]) => Object.keys(values).length));
}

const linkOf = (value) => (typeof value === "string" && value.length <= LINK_MAX && /^https:\/\/[^\s]+$/.test(value) ? value : null);

function postOf(input, now) {
  const account = accountOf(input);
  const at = account && typeof input.at === "string" && /^\d{4}-\d{2}-\d{2}T/.test(input.at) ? Date.parse(input.at) : NaN;
  if (Number.isNaN(at) || at > now) return [];
  const url = linkOf(input.url);
  const iso = new Date(at).toISOString();
  return [{ ...account, id: url || iso, at: iso, url, text: typeof input.text === "string" ? input.text.slice(0, 5000) : "", format: MEDIA.includes(input.media) ? input.media : "text", ...figures(input, OF_A_POST) }];
}

// A post that an automation of the project will publish. Its time says its offset: without one, nobody knows when it is.
function plannedOf(input, now) {
  const account = accountOf(input);
  const at = account && typeof input.at === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/.test(input.at) ? Date.parse(input.at.replace(/([+-]\d{2})(\d{2})$/, "$1:$2")) : NaN;
  const title = typeof input?.title === "string" ? line(input.title, 300) : "";
  if (!title || !(at > now) || at > now + PLANNED_AHEAD_MS) return [];
  return [{ ...account, at: new Date(at).toISOString(), title, format: MEDIA.includes(input.media) ? input.media : null, automation: typeof input.automation === "string" ? line(input.automation, 80) : "", url: linkOf(input.url) }];
}

// { updatedAt, source, accounts: [{ network, handle, days }], posts, planned, error }, or null when the project has no such file.
export async function readFile(ctx, project, now = Date.now()) {
  const nothing = { updatedAt: null, source: "", accounts: [], posts: [], planned: [] };
  let reply;
  try { reply = await ctx.noyau.projects.data({ projectId: project }); }
  catch (failure) {
    // Noyau says itself when its file is too large or broken; anything else stays out of the page.
    return { ...nothing, error: /^\.noyau\/plugins\/[\w-]+\.json is [\w .]+$/.test(failure.message) ? failure.message : "The figures of your agents could not be read. The next update will try again." };
  }
  if (reply?.data === null || reply?.data === undefined) return null;
  const { data } = reply;
  const updatedAt = Math.min(Date.parse(reply.updatedAt) || now, now);
  if (!isObject(data) || data.version !== VERSION || !Array.isArray(data.accounts)) return { ...nothing, updatedAt, error: `${FILE} does not have the expected form. The README of Social describes it.` };
  const today = dayOf(now);
  return {
    updatedAt, source: typeof data.source === "string" ? line(data.source, 40) : "", error: null,
    accounts: data.accounts.slice(0, ACCOUNTS_MAX).flatMap((item) => { const account = accountOf(item); return account ? [{ ...account, days: daysOf(item.days, today) }] : []; }).filter(({ days }) => days.size),
    posts: (Array.isArray(data.posts) ? data.posts : []).slice(0, POSTS_MAX * 2).flatMap((item) => postOf(item, now)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, POSTS_MAX),
    planned: (Array.isArray(data.planned) ? data.planned : []).flatMap((item) => plannedOf(item, now)).sort((a, b) => a.at.localeCompare(b.at)).slice(0, PLANNED_MAX),
  };
}

const stateKey = (project) => `${AGENTS}.${project}`;

// What the pages say about the file: whose it is, its age, why it could not be read.
export async function agentsState(ctx, project, now = Date.now()) {
  const saved = await ctx.storage.get(stateKey(project));
  return saved ? { ...saved, file: FILE, old: !saved.error && now - saved.updatedAt > FRESH_DAYS * 86_400_000 } : null;
}

export async function keepState(ctx, project, file) {
  if (file) await ctx.storage.set(stateKey(project), { updatedAt: file.updatedAt, source: file.source, error: file.error });
  else await ctx.storage.delete(stateKey(project));
}

// Whether the file still follows the number of followers of an account.
export const isFresh = (days, today) => [...days].some(([date, { followers }]) => followers !== undefined && date >= addDays(today, -FRESH_DAYS));
