// What the voice assistant of Noyau may read: figures, planned posts and accounts, as small JSON. Read only.
import { allProjects, historyKey, listAccounts } from "./accounts.js";
import { readFile } from "./agents.js";
import { connectedIds } from "./connections.js";
import { fail } from "./errors.js";
import { FLOWS, metricLabel } from "./metrics.js";
import { NETWORKS, atHandle } from "./networks.js";
import { calendar, postsProjects } from "./posts.js";
import { serving } from "./providers/index.js";
import { addDays, dayOf, followersAt, snapshots } from "./stats.js";

const INTERACTIONS = ["likes", "comments", "shares", "saves"];
const METRICS = ["followers", ...FLOWS, "engagement"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAYS_MAX = 366;
const ROWS_MAX = 60;
const TEXT_MAX = 160;

// The period the host sends: from and to, the person's own dates, both included, and days = to - from.
// Without one: the last 7 days.
export function readRange(query, now = Date.now(), today = dayOf(now)) {
  const from = query.from || (query.to ? query.to : addDays(today, -7));
  const end = query.to || (query.from ? query.from : today);
  if (!DATE.test(from) || !DATE.test(end) || from > end) throw fail("Give the period as two dates, YYYY-MM-DD.");
  const days = (Date.parse(end) - Date.parse(from)) / 86_400_000;
  if (days > DAYS_MAX) throw fail("Ask for a year at most.");
  return { from, to: end, days };
}

const metricOf = (value = "followers") => { const name = value === "impressions" ? "views" : value; if (!METRICS.includes(name)) throw fail(`Ask for one of: ${METRICS.join(", ")}.`); return name; };
const sum = (values) => (values.length ? values.reduce((total, value) => total + value, 0) : null);
const between = (days, from, to) => days.filter(({ date }) => date >= from && date <= to);
const flow = (days, name) => sum(days.filter((day) => day[name]).map((day) => day[name].value));
function rate(days) {
  const audience = days.some((day) => day.views) ? "views" : "reach";
  const counted = days.filter((day) => day[audience]);
  const seen = flow(counted, audience);
  const done = sum(counted.flatMap((day) => INTERACTIONS.filter((name) => day[name]).map((name) => day[name].value)));
  return seen && done !== null ? done / seen : null;
}

// One account's figure: followers on `to` against `from`; a daily figure summed over the `days` days that end on `to`,
// against the same number of days just before. "The last 7 days" is from today - 7 to today: 7 days of figures, not 8.
function figureOf(days, metric, { from, to, days: length }) {
  if (metric === "followers") return { value: followersAt(days, to)?.value ?? null, previous: followersAt(days, from)?.value ?? null };
  const span = Math.max(1, length);
  const start = addDays(to, 1 - span);
  const read = metric === "engagement" ? rate : (list) => flow(list, metric);
  return { value: read(between(days, start, to)), previous: read(between(days, addDays(start, -span), addDays(start, -1))) };
}

const change = (value, previous) => (value === null || previous === null ? { delta: null, pct: null } : { delta: value - previous, pct: previous ? (value - previous) / previous : null });
const known = async (ctx, project) => { if (!project || !(await listAccounts(ctx, project)).length) throw fail("This project has no social accounts in Social.", 404); };

export async function voiceFigures(ctx, query, now = Date.now()) {
  await known(ctx, query.project);
  const metric = metricOf(query.metric);
  const period = readRange(query, now);
  const [accounts, connected] = await Promise.all([listAccounts(ctx, query.project), connectedIds(ctx, query.project)]);
  const rows = await Promise.all(accounts.map(async (account) => {
    const days = snapshots(await ctx.storage.get(historyKey(account.id)) || {}, serving(account, "stats", connected) || account.prefer?.stats);
    const { value, previous } = figureOf(days, metric, period);
    return { network: NETWORKS[account.network].label, handle: atHandle(account.handle), value, previous, ...change(value, previous) };
  }));
  const given = rows.filter(({ value }) => value !== null);
  // A rate is not summed: the whole is the rate of all the interactions over all the audience.
  const total = metric === "engagement" ? null : sum(given.map(({ value }) => value));
  const compared = given.filter(({ previous }) => previous !== null);
  const previous = metric === "engagement" || !compared.length ? null : sum(compared.map(({ previous: before }) => before));
  return {
    metric, label: metricLabel(metric, accounts.map(({ network }) => network)), ...period,
    ...(metric === "engagement" ? { value: null, previous: null, delta: null, pct: null } : { value: total, previous, ...change(compared.length ? sum(compared.map(({ value }) => value)) : null, previous) }),
    accounts: rows, without: rows.length - given.length,
  };
}

// The day it is here. Figures are filed by UTC day, but a post is planned on a day of the person's own calendar.
const localDay = (time) => { const day = new Date(time); return dayOf(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate())); };
const clip = (text) => (text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX - 1)}…` : text);

// The posts planned in the period, in one project or in every project followed or planned here: drafts with a date, scheduled ones, and those of the agents' file.
export async function voicePlanned(ctx, query, now = Date.now()) {
  const { from, to } = readRange(query.date && !query.from ? { from: query.date, to: query.date } : query, now, localDay(now));
  const names = new Map((await ctx.noyau.projects.list().catch(() => ({ projects: [] }))).projects?.map(({ id, name }) => [id, name]) || []);
  const projects = query.project ? [query.project] : [...new Set([...(await allProjects(ctx)).filter(({ accounts }) => accounts.length).map(({ project }) => project), ...await postsProjects(ctx)])];
  const window = { project: null, from: new Date(`${from}T00:00:00`).toISOString(), to: new Date(`${addDays(to, 1)}T00:00:00`).toISOString() };
  const posts = (await Promise.all(projects.map(async (project) => (await calendar(ctx, { ...window, project })).posts.map((post) => ({
    project: names.get(project) || project, at: post.at, status: post.status, source: post.agents ? "agents' file" : "Social",
    text: clip(post.text.replace(/\s+/g, " ").trim()), accounts: post.targets.map(({ label, handle }) => `${label} ${handle ? atHandle(handle) : ""}`.trim()),
  }))))).flat().sort((a, b) => a.at.localeCompare(b.at));
  return { from, to, count: posts.length, posts: posts.slice(0, ROWS_MAX) };
}

export async function voiceAccounts(ctx, query, now = Date.now()) {
  await known(ctx, query.project);
  const [accounts, connected] = await Promise.all([listAccounts(ctx, query.project), connectedIds(ctx, query.project)]);
  const today = dayOf(now);
  return {
    accounts: await Promise.all(accounts.map(async (account) => {
      const service = serving(account, "stats", connected);
      const last = followersAt(snapshots(await ctx.storage.get(historyKey(account.id)) || {}, service || account.prefer?.stats), today);
      return { network: NETWORKS[account.network].label, handle: atHandle(account.handle), followers: last?.value ?? null, on: last?.date ?? null, read: Boolean(service) || Boolean(last) };
    })),
  };
}
