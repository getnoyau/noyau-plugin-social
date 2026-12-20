// Public pages. Noyau follows robots.txt and refuses private addresses: a site that says no is left alone.
export const readPage = (ctx, url) => ctx.web.read(url);

const WAIT_MS = 15_000;
const TRIES = 5;
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// For background work: waits when Noyau's reading budget of the minute is spent.
export async function readLater(ctx, url) {
  for (let attempt = 1; ; attempt += 1) {
    try { return await readPage(ctx, url); }
    catch (failure) {
      if (failure.code !== "rate-limited" || attempt === TRIES) throw failure;
      await pause(WAIT_MS);
    }
  }
}
