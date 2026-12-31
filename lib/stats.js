// Figures of the dashboard, computed from daily snapshots. Pure functions: no storage, no network.
const DAY = 86_400_000;
export const RATE_DAYS = 7;
const INTERACTIONS = ["likes", "comments", "shares", "saves"];
const FLOWS = ["views", "reach", "likes", "comments", "shares", "saves"];
// When two sources read the same day, the chosen service wins, then any other service, what the person entered, the agents' file, and the public page.
const LAST = { manual: 2, agents: 3, web: 4 };
const rank = (source, first) => (source === first ? 0 : LAST[source] || 1);

export const dayOf = (time) => new Date(time).toISOString().slice(0, 10);
export const addDays = (date, days) => dayOf(Date.parse(date) + days * DAY);

// history: { "2026-01-31": { service: { at, followers, … }, agents: { … }, web: { at, followers, approx } } }
export function snapshots(history = {}, first = null) {
  return Object.keys(history).sort().map((date) => {
    const day = { date };
    for (const source of Object.keys(history[date]).sort((a, b) => rank(a, first) - rank(b, first))) {
      const { at, approx, ...values } = history[date][source];
      for (const [name, value] of Object.entries(values)) if (!(name in day)) day[name] = { value, source, at, ...(approx ? { approx: true } : {}) };
    }
    return day;
  });
}

// Latest snapshot holding a follower count on that day or before: a missed day falls back on the nearest earlier one.
export function followersAt(days, date) {
  for (let index = days.length - 1; index >= 0; index -= 1) if (days[index].date <= date && days[index].followers) return { date: days[index].date, ...days[index].followers };
  return null;
}

// The first day, up to `today`, that holds a follower count.
export function firstFollowers(days, today) {
  const day = days.find(({ date, followers }) => followers && date <= today);
  return day ? { date: day.date, ...day.followers } : null;
}
// The day of the latest follower count of these accounts: the changes of a page are all counted from it.
export const lastReading = (accounts, today) => accounts.map(({ days }) => followersAt(days, today)?.date).filter(Boolean).sort().at(-1) || today;

const interactionsOf = (days) => {
  const values = days.flatMap((day) => INTERACTIONS.filter((name) => day[name]).map((name) => day[name].value));
  return values.length ? values.reduce((total, value) => total + value, 0) : null;
};

// `rated`: the interactions of the days whose audience is known, the only ones a rate can use. Interactions and audience of the `RATE_DAYS` days that end on `date`.
export function activity(days, date) {
  const from = addDays(date, -RATE_DAYS);
  const sums = {};
  const week = days.filter(({ date: day }) => day > from && day <= date);
  let count = 0;
  for (const day of week) {
    if (FLOWS.some((name) => day[name])) count += 1;
    for (const name of FLOWS) if (day[name]) sums[name] = (sums[name] || 0) + day[name].value;
  }
  const base = "views" in sums ? "views" : "reach";
  return { days: count, interactions: interactionsOf(week), audience: sums[base] ?? null, rated: interactionsOf(week.filter((day) => day[base])) };
}

const rateOf = (parts) => {
  const usable = parts.filter(({ rated, audience }) => rated !== null && audience);
  const audience = usable.reduce((sum, part) => sum + part.audience, 0);
  return audience ? usable.reduce((sum, part) => sum + part.rated, 0) / audience : null;
};

const change = (now, before) => ({ value: now - before, percent: before ? (now - before) / before : null });

const sumOf = (days, name, from, to) => {
  const values = days.filter(({ date }) => date > from && date <= to).map((day) => day[name]?.value).filter((value) => value !== undefined);
  return values.length ? values.reduce((total, value) => total + value, 0) : null;
};

// Each daily figure over the `compare` days that end on the last day any account has one, and over the days before.
// The change only counts the accounts that have the figure in both.
function flowsOf(accounts, { today, compare }) {
  const end = accounts.map(({ days }) => days.findLast((day) => day.date <= today && FLOWS.some((name) => day[name]))?.date).filter(Boolean).sort().at(-1);
  if (!end) return Object.fromEntries(FLOWS.map((name) => [name, null]));
  const start = addDays(end, -compare);
  const earlier = addDays(start, -compare);
  return Object.fromEntries(FLOWS.map((name) => {
    const parts = accounts.map(({ days }) => ({ now: sumOf(days, name, start, end), before: sumOf(days, name, earlier, start) })).filter(({ now }) => now !== null);
    if (!parts.length) return [name, null];
    const both = parts.filter(({ before }) => before !== null);
    const total = (items, pick) => items.reduce((sum, item) => sum + pick(item), 0);
    return [name, { value: total(parts, ({ now }) => now), since: start, until: end, delta: both.length ? change(total(both, ({ now }) => now), total(both, ({ before }) => before)) : null }];
  }));
}

// Headline figures of a set of accounts. Every delta compares the same accounts on both dates, `at` and `compare` days before, as the chart does.
export function summary(accounts, { today, compare, at = lastReading(accounts, today) }) {
  const followed = [];
  const rates = [];
  for (const { days } of accounts) {
    const last = followersAt(days, today);
    const base = last && followersAt(days, addDays(at, -compare));
    if (last) followed.push({ last, base });
    const lastDay = days.findLast((day) => day.date <= today && FLOWS.some((name) => day[name]))?.date;
    if (lastDay) rates.push({ now: activity(days, lastDay), before: activity(days, addDays(lastDay, -compare)) });
  }
  const compared = followed.filter(({ base }) => base);
  const sum = (items, pick) => items.reduce((total, item) => total + pick(item), 0);
  const ratedTwice = rates.filter(({ now, before }) => rateOf([now]) !== null && rateOf([before]) !== null);
  const engagement = rateOf(rates.map(({ now }) => now));
  const withInteractions = rates.filter(({ now }) => now.interactions !== null);
  return {
    followers: followed.length ? sum(followed, ({ last }) => last.value) : null,
    approx: followed.some(({ last }) => last.approx),
    followersDelta: compared.length
      ? { ...change(sum(compared, ({ last }) => last.value), sum(compared, ({ base }) => base.value)), since: compared.map(({ base }) => base.date).sort()[0], accounts: compared.length, of: followed.length }
      : null,
    engagement,
    engagementDelta: ratedTwice.length
      ? { ...change(rateOf(ratedTwice.map(({ now }) => now)), rateOf(ratedTwice.map(({ before }) => before))), days: Math.min(...ratedTwice.map(({ before }) => before.days)) }
      : null,
    interactions: withInteractions.length ? sum(withInteractions, ({ now }) => now.interactions) : null,
    flows: flowsOf(accounts, { today, compare }),
  };
}

// One point per day. Followers carry the last known value over missed days, and the first one over the days before it:
// the line only moves when an audience does, never because an account starts to be measured. `accounts` says how many were measured by then.
export function series(accounts, { today, range }) {
  const points = [];
  for (let back = range - 1; back >= 0; back -= 1) {
    const date = addDays(today, -back);
    const known = accounts.filter(({ days }) => followersAt(days, date)).length;
    const counted = known ? accounts.map(({ days }) => followersAt(days, date) || firstFollowers(days, today)).filter(Boolean) : [];
    const recent = accounts.map(({ days }) => activity(days, date));
    const interactions = recent.filter((part) => part.interactions !== null);
    points.push({
      date,
      followers: counted.length ? counted.reduce((total, { value }) => total + value, 0) : null,
      engagement: rateOf(recent),
      interactions: interactions.length ? interactions.reduce((total, part) => total + part.interactions, 0) : null,
      // What the accounts gave that day, not carried over: a day without a figure stays empty.
      ...Object.fromEntries(FLOWS.map((name) => { const values = accounts.map(({ days }) => days.find((day) => day.date === date)?.[name]?.value).filter((value) => value !== undefined); return [name, values.length ? values.reduce((total, value) => total + value, 0) : null]; })),
      accounts: known,
    });
  }
  const first = points.findIndex((point) => point.followers !== null || point.engagement !== null);
  return first < 0 ? [] : points.slice(first);
}

// Every figure of one account over the `range` days that end `today`. A figure no source gave stays null, never 0.
export function periodOf(days, { today, range }) {
  const from = addDays(today, -range);
  const period = days.filter(({ date }) => date > from && date <= today);
  const sums = {};
  const sources = new Set();
  for (const day of period) for (const name of FLOWS) if (day[name]) { sums[name] = (sums[name] || 0) + day[name].value; sources.add(day[name].source); }
  const last = followersAt(days, today);
  const base = last && followersAt(days, from);
  if (last) sources.add(last.source);
  const posts = period.findLast((day) => day.posts)?.posts ?? null;
  const audience = "views" in sums ? "views" : "reach";
  const rated = interactionsOf(period.filter((day) => day[audience]));
  return {
    followers: last?.value ?? null, approx: Boolean(last?.approx), change: base && base.date < last.date ? last.value - base.value : null,
    posts: posts?.value ?? null, ...Object.fromEntries(FLOWS.map((name) => [name, sums[name] ?? null])),
    interactions: interactionsOf(period), engagement: rated !== null && sums[audience] ? rated / sums[audience] : null,
    sources: [...sources],
  };
}
