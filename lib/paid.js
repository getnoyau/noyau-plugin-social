// Services that bill each read: the last answer is kept, and an account is asked again only after 20 hours, whatever asks for it.
const AGAIN_MS = 20 * 3_600_000;
const FORGOTTEN_MS = 3 * 86_400_000;
// The service said no before it read anything: nothing was billed.
const UNBILLED = ["key", "access", "busy"];

// The same reply as `client.stats`, with rows on the day they were read and `at`, the time of each reading.
export async function readPaid(ctx, { id, client }, handles, { today, now }) {
  const key = `paid.${id}`;
  const held = Object.fromEntries(Object.entries((await ctx.storage.get(key)) || {}).filter(([, { at }]) => now - at < FORGOTTEN_MS));
  const keep = () => ctx.storage.set(key, held);
  const replies = [];
  let stopped = null;
  for (const handle of handles) {
    const name = handle.toLowerCase();
    let last = held[name];
    if (!last || now - last.at >= AGAIN_MS) {
      if (stopped) { replies.push({ handle, errors: { [name]: stopped } }); continue; }
      // Written before asking: a run cut short must not pay twice.
      held[name] = { at: now };
      await keep();
      const reply = await client.stats([name], today, today);
      const error = reply.errors[name];
      if (error && UNBILLED.includes(error.code)) {
        if (last) held[name] = last; else delete held[name];
        if (error.code !== "busy") stopped = error;
        replies.push({ handle, ...reply });
        await keep();
        continue;
      }
      last = held[name] = { at: now, ...reply };
      await keep();
    }
    replies.push({ handle, ...last });
  }
  const all = { rows: [], totals: {}, partial: [], errors: {}, at: {}, limited: false };
  for (const { handle, at, rows = [], totals = {}, partial = [], errors = {} } of replies) {
    const name = handle.toLowerCase();
    all.rows.push(...rows.map((row) => ({ ...row, account: handle })));
    if (totals[name]) all.totals[handle] = totals[name];
    if (partial.length) all.partial.push(handle);
    if (errors[name]) all.errors[handle] = errors[name];
    if (at) all.at[handle] = at;
  }
  return all;
}
