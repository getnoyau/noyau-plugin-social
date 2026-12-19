// The publishing calendar of each project: drafts stay here, planned posts are handed to a publisher (Zernio today).
import { createHash, randomUUID } from "node:crypto";
import { fail, listAccounts, projectKey } from "./accounts.js";
import { NETWORKS } from "./networks.js";
import { zernioPublisher } from "./publish-zernio.js";
import { ZERNIO_KEY } from "./sync.js";

// A publisher posts at once when the time has passed, so a time too close is refused here.
const LEAD_MS = 5 * 60_000;
const AHEAD_MAX_MS = 366 * 86_400_000;
const KEPT_MS = 400 * 86_400_000;
const WINDOW_MAX_MS = 62 * 86_400_000;
// After this long, a post the publisher does not know was never received.
const UNSURE_MS = 2 * 60_000;
const ROUTE_MS = 8500;
const CHECK_MS = 4000;
const POSTS_MAX = 1000;
const TEXT_MAX = 20_000;
const MEDIA_MAX = 20;
const MEDIA_TYPES = ["image", "video", "gif", "document"];
const MISSING_MAX = 10;
const TIKTOK = ["inbox", "public", "private"];
const VISIBILITY = ["public", "unlisted", "private"];
const EDITABLE = ["draft", "scheduled"];
const SETTLED = ["published", "failed", "cancelled"];

const postsKey = (project) => projectKey(project).replace(/^project\./, "posts.");
const readPosts = async (ctx, project) => (await ctx.storage.get(postsKey(project)))?.posts || [];

// Requests run at the same time in one process: each read-then-write waits for the one before it.
const queues = new Map();
function exclusive(name, work) {
  const run = (queues.get(name) || Promise.resolve()).then(work);
  const tail = run.catch(() => {});
  queues.set(name, tail);
  tail.then(() => { if (queues.get(name) === tail) queues.delete(name); });
  return run;
}

// Changes one post and saves the list. `change` returns the new post, or null to delete it.
const mutate = (ctx, project, id, change) => exclusive(postsKey(project), async () => {
  const posts = await readPosts(ctx, project);
  const index = posts.findIndex((post) => post.id === id);
  if (index < 0) throw fail("This post is no longer in the calendar.", 404);
  const next = change(posts[index]);
  if (next) posts[index] = { ...next, updatedAt: Date.now() };
  else posts.splice(index, 1);
  await ctx.storage.set(postsKey(project), { posts });
  return next;
});

const within = (work, ms) => {
  let timer;
  return Promise.race([work, new Promise((resolve) => { timer = setTimeout(resolve, Math.max(0, ms), null); })]).finally(() => clearTimeout(timer));
};

async function publisherOf(ctx) {
  const key = await ctx.accountSecrets.get(ZERNIO_KEY);
  if (!key) throw fail("Connect Zernio to schedule posts.", 422, "zernio-missing");
  return zernioPublisher(ctx, key);
}

function readTime(value) {
  if (value == null || value === "") return null;
  const time = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?Z$/.test(value) ? Date.parse(value) : NaN;
  if (Number.isNaN(time)) throw fail("Enter a valid date and time.", 400, "at");
  return new Date(time).toISOString();
}

function readTimezone(value) {
  try { return value ? new Intl.DateTimeFormat("en", { timeZone: String(value) }).resolvedOptions().timeZone : null; } catch { return null; }
}

function readMedia(items) {
  if (!Array.isArray(items)) return [];
  if (items.length > MEDIA_MAX) throw fail(`A post can hold ${MEDIA_MAX} files.`, 400, "media");
  return items.map(({ type, url } = {}) => {
    let address;
    try { address = new URL(String(url).trim()); } catch { address = null; }
    if (address?.protocol !== "https:" || address.username || address.href.length > 2000) throw fail("Media links must start with https://.", 400, "media");
    if (!MEDIA_TYPES.includes(type)) throw fail("Choose the type of each file.", 400, "media");
    return { type, url: address.href };
  });
}

const readOptions = ({ tiktok, title, visibility } = {}) => ({
  tiktok: TIKTOK.includes(tiktok) ? tiktok : "inbox",
  title: String(title || "").trim().slice(0, 100),
  visibility: VISIBILITY.includes(visibility) ? visibility : "public",
});

async function readDraft(ctx, project, body, before) {
  const accounts = await listAccounts(ctx, project);
  const wanted = Array.isArray(body.accounts) ? [...new Set(body.accounts.map(String))] : [];
  // An account removed since then stays on the posts that already had it.
  const targets = wanted.map((id) => {
    const account = accounts.find((item) => item.id === id);
    return account ? { id, network: account.network, handle: account.handle, link: account.zernioId } : before?.targets.find((item) => item.id === id);
  }).filter(Boolean);
  const text = String(body.text || "").replace(/\r\n/g, "\n").trimEnd();
  if (text.length > TEXT_MAX) throw fail("This text is too long.", 400, "text");
  return { text, targets, media: readMedia(body.media), at: readTime(body.at), timezone: readTimezone(body.timezone), options: readOptions(body.options) };
}

function checkReady(post, now, { consent }) {
  if (!post.targets.length) throw fail("Choose at least one account.", 400, "accounts");
  const loose = post.targets.find(({ link }) => !link);
  if (loose) throw fail(`Link @${loose.handle} (${NETWORKS[loose.network].label}) to its Zernio account first, in Accounts.`, 400, "accounts");
  if (!post.text.trim() && !post.media.length) throw fail("Write a text or add a file.", 400, "text");
  if (!post.at) throw fail("Choose a date and a time.", 400, "at");
  if (Date.parse(post.at) < now + LEAD_MS) throw fail("Choose a time at least 5 minutes from now.", 400, "at");
  if (Date.parse(post.at) > now + AHEAD_MAX_MS) throw fail("Choose a date within a year.", 400, "at");
  if (post.options.tiktok !== "inbox" && post.targets.some(({ network }) => network === "tiktok") && consent !== true) throw fail("Confirm that you agree to publish this post on TikTok.", 400, "consent");
}

const draftIssue = (post) => (post.text || post.media.length || post.targets.length ? null : fail("Write a text, add a file or choose an account.", 400, "text"));

// What the page shows. Publisher ids stay on the server.
function publicPost({ id, text, media, options, at, status, targets, results = [], unsure, note, external }) {
  return {
    id, text, media, options: options || null, at, status, unsure: Boolean(unsure), note: note || null, external: external === true,
    targets: targets.map((target) => {
      const result = target.link ? results.find(({ link }) => link === target.link) : null;
      return { id: target.id || null, network: target.network, label: NETWORKS[target.network].label, handle: target.handle || null, linked: Boolean(target.link), status: result?.status || null, url: result?.url || null, error: result?.error || null };
    }),
  };
}

// What the publisher says about a post it holds wins over the copy kept here.
const adopt = (post, remote) => ({
  ...post, providerId: remote.providerId, status: remote.status, at: remote.at || post.at, text: remote.text || post.text, results: remote.results,
  // Links Zernio copied to its own storage are the same files.
  media: remote.media.length ? remote.media : post.media, unsure: null, note: null,
});
const gone = (post, note = null) => ({ ...post, status: "cancelled", providerId: null, results: [], unsure: null, note });

function readWindow({ from, to }) {
  const [start, end] = [readTime(from), readTime(to)];
  if (!start || !end || !(Date.parse(end) > Date.parse(start)) || Date.parse(end) - Date.parse(start) > WINDOW_MAX_MS) throw fail("Choose a shorter period.");
  return { from: start, to: end, has: ({ at }) => at >= start && at < end };
}

async function view(ctx, project, window, external = []) {
  const posts = await readPosts(ctx, project);
  const shown = [...posts.filter((post) => post.at && window.has(post)), ...external].sort((a, b) => a.at.localeCompare(b.at));
  return {
    posts: shown.map(publicPost),
    undated: posts.filter(({ at }) => !at).sort((a, b) => b.updatedAt - a.updatedAt).map(publicPost),
    accounts: (await listAccounts(ctx, project)).map(({ id, network, handle, zernioId }) => ({ id, network, label: NETWORKS[network].label, handle, linked: Boolean(zernioId) })),
    connected: Boolean(await ctx.accountSecrets.get(ZERNIO_KEY)),
  };
}

export const calendar = (ctx, query) => view(ctx, query.project, readWindow(query));

// Reads the period again from the publisher: states, moves made there, and posts created there for these accounts.
export async function syncCalendar(ctx, query) {
  const { project } = query;
  const window = readWindow(query);
  if (!(await ctx.accountSecrets.get(ZERNIO_KEY))) return { ...(await view(ctx, project, window)), error: null };
  const publisher = await publisherOf(ctx);
  const [accounts, before] = await Promise.all([listAccounts(ctx, project), readPosts(ctx, project)]);
  const held = before.filter(({ providerId }) => providerId);
  const inWindow = held.filter(window.has);
  const links = [...new Set([...accounts.map(({ zernioId }) => zernioId), ...inWindow.flatMap(({ targets }) => targets.map(({ link }) => link))].filter(Boolean))];
  const lost = [];
  let remote = [];
  let error = null;
  try {
    const done = await within((async () => {
      remote = links.length ? await publisher.list(links, window.from, window.to) : [];
      const listed = new Set(remote.map(({ providerId }) => providerId));
      // Not in the list any more: moved to another period, or deleted there.
      for (const post of inWindow.filter(({ providerId, status }) => !listed.has(providerId) && !SETTLED.includes(status)).slice(0, MISSING_MAX)) {
        const found = await publisher.one(post.providerId);
        if (found) remote.push(found); else lost.push(post.id);
      }
      for (const post of before.filter(({ unsure, providerId }) => unsure && !providerId).slice(0, MISSING_MAX)) {
        const found = remote.find(({ ownId }) => ownId === post.id) || await publisher.find(post.id);
        if (found) remote.push(found); else if (Date.now() - post.unsure > UNSURE_MS) lost.push(post.id);
      }
      return true;
    })(), ROUTE_MS);
    if (!done) error = "Zernio took too long to answer. The calendar shows the last known state.";
  } catch (failure) { error = /next update/.test(failure.message) ? "Zernio did not answer. The calendar shows the last known state." : failure.message; }

  const mine = new Map();
  for (const item of remote) {
    const own = before.find((post) => post.providerId === item.providerId || (post.id === item.ownId && (post.unsure || post.providerId)));
    if (own) mine.set(own.id, item);
  }
  const oldest = new Date(Date.now() - KEPT_MS).toISOString();
  await exclusive(postsKey(project), async () => {
    const posts = await readPosts(ctx, project);
    const next = posts.filter((post) => !(SETTLED.includes(post.status) && post.at && post.at < oldest)).map((post) => {
      // Changed while Zernio was answering: that change is newer.
      if (before.find(({ id }) => id === post.id)?.updatedAt !== post.updatedAt) return post;
      if (mine.has(post.id)) return adopt(post, mine.get(post.id));
      if (lost.includes(post.id)) return post.providerId ? gone(post, "Deleted in Zernio.") : { ...post, unsure: null, note: null };
      return post;
    });
    if (JSON.stringify(next) !== JSON.stringify(posts)) await ctx.storage.set(postsKey(project), { posts: next });
  });
  const current = await readPosts(ctx, project);
  const known = new Set(current.flatMap(({ id, providerId }) => [id, providerId]).filter(Boolean));
  const external = remote.filter((item) => !known.has(item.providerId) && !known.has(item.ownId) && item.at && window.has(item)).map((item) => ({
    ...item, id: `zernio-${item.providerId}`, external: true,
    targets: item.results.map(({ link, network }) => ({ network, link, handle: accounts.find(({ zernioId }) => zernioId === link)?.handle || null })),
  }));
  return { ...(await view(ctx, project, window, external)), error };
}

export async function createPost(ctx, body = {}) {
  const draft = await readDraft(ctx, body.project, body);
  const empty = draftIssue(draft);
  if (empty) throw empty;
  const post = { id: randomUUID(), ...draft, status: "draft", createdAt: Date.now(), updatedAt: Date.now() };
  await exclusive(postsKey(body.project), async () => {
    const posts = await readPosts(ctx, body.project);
    if (posts.length >= POSTS_MAX) throw fail(`A calendar can hold ${POSTS_MAX} posts. Delete old ones first.`);
    await ctx.storage.set(postsKey(body.project), { posts: [...posts, post] });
  });
  return { post: publicPost(post) };
}

const one = async (ctx, project, id) => {
  const post = (await readPosts(ctx, project)).find((item) => item.id === id);
  if (!post) throw fail("This post is no longer in the calendar.", 404);
  return post;
};

// Saves a draft, or changes a planned post in Zernio too. Text, accounts and time can all change until it is published.
export const updatePost = (ctx, id, body = {}) => exclusive(`post:${id}`, async () => {
  const { project } = body;
  const before = await one(ctx, project, id);
  if (!EDITABLE.includes(before.status)) throw fail("This post can no longer be changed.", 409);
  const draft = await readDraft(ctx, project, body, before);
  if (before.status === "draft") {
    const empty = draftIssue(draft);
    if (empty) throw empty;
    return { post: publicPost(await mutate(ctx, project, id, (post) => ({ ...post, ...draft }))) };
  }
  return hand(ctx, project, { ...before, ...draft }, body.consent);
});

export const schedulePost = (ctx, id, { project, consent } = {}) => exclusive(`post:${id}`, async () => {
  const post = await one(ctx, project, id);
  if (!EDITABLE.includes(post.status)) throw fail("This post can no longer be scheduled.", 409);
  return hand(ctx, project, post, consent);
});

// Gives the post to the publisher. Returns { post } once it is planned there, or { issues } when a network would refuse it.
async function hand(ctx, project, wanted, consent) {
  const started = Date.now();
  const left = () => started + ROUTE_MS - Date.now();
  checkReady(wanted, started, { consent });
  const publisher = await publisherOf(ctx);
  const issues = await within(publisher.check(wanted), CHECK_MS);
  if (issues?.length) return { issues: issues.map(({ network, message }) => ({ label: NETWORKS[network]?.label || null, message })) };
  let { providerId } = wanted;
  // An earlier attempt had no clear answer: look for its post before sending another.
  if (!providerId && wanted.unsure) {
    const search = await within(publisher.find(wanted.id).then((found) => ({ found })), left());
    if (!search) throw fail("Zernio took too long to answer. Try again in a minute.", 502);
    providerId = search.found?.providerId || null;
  }
  // Written before the request, so a request cut off in the middle is never forgotten.
  if (!providerId) await mutate(ctx, project, wanted.id, (post) => ({ ...post, unsure: Date.now() }));
  const attempt = `${wanted.id}.${createHash("sha256").update(JSON.stringify([wanted.text, wanted.media, wanted.targets, wanted.at, wanted.options])).digest("hex").slice(0, 24)}`;
  try {
    const remote = await within(providerId ? publisher.change({ ...wanted, providerId }) : publisher.schedule(wanted, attempt), left());
    if (!remote) throw fail("Zernio did not confirm the request.", 502, "unsure");
    return { post: publicPost(await mutate(ctx, project, wanted.id, (post) => adopt({ ...post, ...wanted }, remote))) };
  } catch (error) {
    if (error.code === "unsure") throw fail("Zernio did not confirm this change. Check the calendar in a minute before trying again.", error.statusCode, "unsure");
    if (!providerId) await mutate(ctx, project, wanted.id, (post) => ({ ...post, unsure: null }));
    throw error;
  }
}

// Cancels in Zernio first: the post is only shown as cancelled once Zernio no longer holds it.
export const cancelPost = (ctx, id, { project } = {}) => exclusive(`post:${id}`, async () => {
  const post = await one(ctx, project, id);
  if (post.status !== "scheduled") throw fail("Only a scheduled post can be cancelled.", 409);
  const done = await within((await publisherOf(ctx)).cancel(post.providerId).then(() => true), ROUTE_MS);
  if (!done) throw fail("Zernio did not confirm the cancellation. Check the calendar in a minute.", 502, "unsure");
  const late = Date.parse(post.at) - Date.now() < (post.targets.some(({ network }) => network === "youtube") ? 15 * 60_000 : 60_000);
  return { post: publicPost(await mutate(ctx, project, id, (item) => gone(item, late ? "Cancelled just before its time: check the networks." : null))) };
});

export const deletePost = (ctx, id, project) => exclusive(`post:${id}`, async () => {
  const post = await one(ctx, project, id);
  if (post.unsure) throw fail("Zernio has not confirmed this post yet. Wait for the calendar to update, then try again.", 409);
  if (["scheduled", "publishing", "approval"].includes(post.status)) throw fail("Cancel this post before deleting it.", 409);
  if (post.status === "published" || post.results?.some(({ status }) => status === "published")) throw fail("A published post stays in the calendar.", 409);
  // A post Zernio still holds would come back with the next update.
  if (post.providerId) await (await publisherOf(ctx)).cancel(post.providerId);
  await mutate(ctx, project, id, () => null);
  return { ok: true };
});
