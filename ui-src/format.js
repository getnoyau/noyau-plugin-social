const whole = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
const large = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 });
const day = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", timeZone: "UTC" });

// "company/atlas" and "in/atlas" are two pages: the kind stays.
// A handle saved before 0.3.14 may still be percent-encoded: shown as LinkedIn shows it.
const readable = (handle) => { try { return decodeURIComponent(handle); } catch { return handle; } };
export const at = (handle) => (handle.includes("/") ? readable(handle) : `@${handle}`);
export const list = (items) => new Intl.ListFormat("en").format(items);
export const count = (value) => (Math.abs(value) >= 1_000_000 ? large : whole).format(value);
// Axis labels with just enough digits for two neighbours to differ.
export function axisCount(value, step) {
  if (Math.abs(value) < 10_000) return whole.format(value);
  const unit = Math.abs(value) >= 1_000_000 ? 1_000_000 : 1000;
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: Math.max(0, Math.ceil(-Math.log10(step / unit))) }).format(value);
}
export function axisPercent(value, step) {
  const digits = [0, 1].find((places) => Math.abs(step * 100 - Number((step * 100).toFixed(places))) < 1e-6) ?? 2;
  return percent(value, digits);
}
export const fileSize = (bytes) => (!bytes ? "" : bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} kB` : `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`);
export const percent = (value, digits = 1) => `${(value * 100).toFixed(digits)}%`;
// A change that rounds to zero has no sign.
export const signed = (text, value) => `${!/[1-9]/.test(text) ? "" : value > 0 ? "+" : value < 0 ? "−" : ""}${text}`;
// The colour and the arrow follow what is written, never a difference too small to show.
export const directionOf = (text) => (text.startsWith("+") ? "up" : text.startsWith("−") ? "down" : "flat");
export const followersChange = ({ value, percent: ratio }) => `${signed(count(Math.abs(value)), value)}${ratio === null ? "" : ` (${signed(percent(Math.abs(ratio)), value)})`}`;
export function rateChange({ value, percent: ratio }) {
  const points = signed(`${Math.abs(value * 100).toFixed(1)} pt`, value);
  return ratio === null || directionOf(points) === "flat" ? points : `${points} (${signed(percent(Math.abs(ratio), 0), value)})`;
}
export const shortDate = (date) => day.format(new Date(date));
export const plural = (value, one, many = `${one}s`) => `${whole.format(value)} ${value === 1 ? one : many}`;

export function ago(time, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - time) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} days ago`;
}
