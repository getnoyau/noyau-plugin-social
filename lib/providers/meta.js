// The errors of Meta's Graph API, shared by Instagram and Facebook. developers.facebook.com/docs/graph-api/guides/error-handling
import { dayOf } from "../stats.js";
import { number, some, STOPPING } from "./read.js";

const KEY = [102, 190];
const ACCESS = [3, 10];
const BUSY = [4, 17, 32, 613];

export function metaCode(status, body) {
  const code = body?.error?.code;
  if (KEY.includes(code)) return "key";
  if (ACCESS.includes(code) || (code >= 200 && code < 300)) return "access";
  if (BUSY.includes(code) || (code >= 80000 && code < 80100)) return "busy";
  return status === 400 ? "refused" : null;
}

// Whether Meta said no. Without an answer, or with a failure of its own, nobody knows what was done.
export const isClear = ({ status, detail }) => status >= 400 && status < 500 && Boolean(detail) && !(detail.code < 3);
// Meta's own numbers for a failure. Its words stay out: they can quote the request.
export const metaDetail = (body) => (body?.error ? { code: body.error.code, subcode: body.error.error_subcode } : null);

const DAY_MS = 86_400_000;
const AT_ONCE = 5;
// Meta writes its times as 2026-01-31T08:00:00+0000.
export const isoOf = (time) => (Number.isFinite(Date.parse(time)) ? new Date(time).toISOString() : null);
// Meta gives the end of each day, in its own time zone: the day is the one that holds most of it.
export const dayEnding = (end) => (Number.isFinite(Date.parse(end)) ? dayOf(Date.parse(end) - DAY_MS / 2) : null);

// The figures of each post, the newest first, a few at a time. `labels`: Meta's name of each figure, and this plugin's. `read(item, names)` asks Meta.
// A figure refused for the first post is not asked for the others. A missing right or a limit ends the questions. What is not given stays unknown.
export async function measure(items, labels, read) {
  const names = Object.keys(labels);
  let asked = names;
  let isOver = false;
  const one = async (item, wanted) => {
    if (isOver) return {};
    try {
      const { data = [] } = await read(item, wanted);
      return Object.fromEntries(data.filter(({ name }) => labels[name]).map(({ name, values, total_value: total }) => [labels[name], number(values?.[0]?.value ?? total?.value)]).filter(([, value]) => value !== null));
    } catch (failure) {
      if (!failure.statusCode) throw failure;
      if (STOPPING.includes(failure.code)) isOver = true;
      return failure.code === "refused" ? null : {};
    }
  };
  if (!items.length) return [];
  let first = await one(items[0], asked);
  if (!first) {
    const alone = await some(names, AT_ONCE, (name) => one(items[0], [name]));
    // None accepted: this post is the exception, not the figures.
    if (alone.some(Boolean)) asked = names.filter((_, index) => alone[index]);
    first = Object.assign({}, ...alone);
  }
  return [first, ...(await some(items.slice(1), AT_ONCE, (item) => one(item, asked))).map((values) => values || {})];
}
