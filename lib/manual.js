// Figures the person types, for a network that nothing may read automatically (`byHand` in networks.js).
import { historyKey, listAccounts } from "./accounts.js";
import { fail } from "./errors.js";
import { NETWORKS, byHand } from "./networks.js";
import { exclusive } from "./queue.js";
import { addDays, dayOf } from "./stats.js";

export const MANUAL = "manual";
export const MANUAL_LABEL = "Entered by hand";
const FIGURES = ["followers", "views", "likes", "comments"];
// As far back as a day can be typed, shown again and corrected.
export const BACK_DAYS = 30;
const MOST = 10_000_000_000;

function readFigure(value, name) {
  if (value === null || value === undefined || value === "") return null;
  const figure = typeof value === "string" && /^\d{1,11}$/.test(value.trim()) ? Number(value) : value;
  if (!Number.isSafeInteger(figure) || figure < 0 || figure > MOST) throw fail("Enter whole numbers only, without spaces.", 400, name);
  return figure;
}

// One day at a time. It replaces what was entered for that day, and a day without any figure is taken off.
export const enterFigures = (ctx, project, id, input = {}, now = Date.now()) => exclusive(`history/${ctx.profile?.id}/${id}`, async () => {
  const account = (await listAccounts(ctx, project)).find((item) => item.id === id);
  if (!account) throw fail("This account is no longer in the project.", 404);
  if (!byHand(account.network)) throw fail(`Social reads the figures of ${NETWORKS[account.network].label} itself.`, 400);
  const { date } = input;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || dayOf(Date.parse(date)) !== date) throw fail("Choose a day.", 400, "date");
  if (date > dayOf(now) || date < addDays(dayOf(now), -BACK_DAYS)) throw fail("Choose one of the last 30 days, today at the latest.", 400, "date");
  const values = Object.fromEntries(FIGURES.map((name) => [name, readFigure(input[name], name)]).filter(([, value]) => value !== null));
  const history = (await ctx.storage.get(historyKey(id))) || {};
  const { [MANUAL]: _before, ...others } = history[date] || {};
  const day = Object.keys(values).length ? { ...others, [MANUAL]: { at: now, ...values } } : others;
  const { [date]: _day, ...rest } = history;
  await ctx.storage.set(historyKey(id), Object.keys(day).length ? { ...rest, [date]: day } : rest);
});

// What was entered lately, by day, to be shown again and corrected. null for a network Social reads.
export async function entered(ctx, { id, network }, now = Date.now()) {
  if (!byHand(network)) return null;
  const oldest = addDays(dayOf(now), -BACK_DAYS);
  const history = (await ctx.storage.get(historyKey(id))) || {};
  return Object.fromEntries(Object.entries(history).filter(([date, day]) => date >= oldest && day[MANUAL]).map(([date, { [MANUAL]: { at: _at, ...values } }]) => [date, values]));
}
