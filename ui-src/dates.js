// Days and weeks of the calendar, in the browser's time zone. Weeks start on Monday.
const two = (value) => String(value).padStart(2, "0");
export const dayKey = (date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
export const timeOf = (date) => `${two(date.getHours())}:${two(date.getMinutes())}`;
export const dateOf = (key) => new Date(`${key}T00:00`);
export const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const monday = (date) => addDays(date, -((date.getDay() + 6) % 7));

// Days shown for a month (whole weeks), a week, or a list (the days of the month only).
export function daysOf(mode, anchor) {
  const date = dateOf(anchor);
  if (mode === "list") return Array.from({ length: new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate() }, (_, index) => dayKey(new Date(date.getFullYear(), date.getMonth(), index + 1)));
  const first = monday(mode === "month" ? new Date(date.getFullYear(), date.getMonth(), 1) : date);
  let length = 7;
  if (mode === "month") { const last = new Date(date.getFullYear(), date.getMonth() + 1, 0); while (addDays(first, length) <= last) length += 7; }
  return Array.from({ length }, (_, index) => dayKey(addDays(first, index)));
}

// The same place one month or one week later or earlier. The 31st never skips a short month.
export function move(mode, anchor, step) {
  const date = dateOf(anchor);
  return dayKey(mode !== "week" ? new Date(date.getFullYear(), date.getMonth() + step, 1) : addDays(date, step * 7));
}

export const windowOf = (days) => ({ from: dateOf(days[0]).toISOString(), to: addDays(dateOf(days.at(-1)), 1).toISOString() });

const format = (options) => { const formatter = new Intl.DateTimeFormat("en", options); return (key) => formatter.format(dateOf(key)); };
export const weekday = format({ weekday: "short" });
export const longDay = format({ weekday: "long", day: "numeric", month: "long" });
export const shortDay = format({ weekday: "short", day: "numeric", month: "short", year: "numeric" });
export const tileDay = format({ weekday: "short", day: "numeric", month: "short" });
const monthTitle = format({ month: "long", year: "numeric" });
const dayMonth = format({ day: "numeric", month: "short" });
const weekTitle = (first, last) => `${dayMonth(first)} – ${first.slice(0, 7) === last.slice(0, 7) ? dateOf(last).getDate() : dayMonth(last)}, ${last.slice(0, 4)}`;
export const titleOf = (mode, anchor, days) => (mode === "week" ? weekTitle(days[0], days[6]) : monthTitle(anchor));

// Proposed time for a new post on a day: 10:00, or the next full hour at least 15 minutes away.
export function proposedTime(key, now = new Date()) {
  const ten = new Date(`${key}T10:00`);
  const soon = new Date(now.getTime() + 15 * 60_000);
  if (ten >= soon) return ten;
  const next = new Date(soon.getFullYear(), soon.getMonth(), soon.getDate(), soon.getHours() + 1);
  return next;
}
