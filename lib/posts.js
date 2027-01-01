// The publishing calendar of each project: drafts stay here, planned posts are handed to the service that publishes for their accounts.
import { createHash, randomUUID } from "node:crypto";
import { listAccounts, matchesOf, projectKey } from "./accounts.js";
import { readFile } from "./agents.js";
import { clientOf } from "./connections.js";
import { fail } from "./errors.js";
import { NETWORKS, NETWORK_IDS, atHandle, byHand, sameHandle } from "./networks.js";
import { isHeldHere, nameOf, providerOf } from "./providers/index.js";
import { learnRights, publishing, storageFor, throughProject } from "./publishing.js";
import { exclusive } from "./queue.js";
import { isThumbId, thumbOf } from "./thumbs.js";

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
const FILE_NAME_MAX = 300;
const MISSING_MAX = 10;
const DUE_MAX = 40;
const TIKTOK = ["inbox", "public", "private"];
const VISIBILITY = ["public", "unlisted", "private"];
const EDITABLE = ["draft", "scheduled"];
const SETTLED = ["published", "failed", "cancelled"];

const list = new Intl.ListFormat("en", { type: "disjunction" });
const all = new Intl.ListFormat("en", { type: "conjunction" });

const postsKey = (project) => projectKey(project).replace(/^project\./, "posts.");
const readPosts = async (ctx, project) => (await ctx.storage.get(postsKey(project)))?.posts || [];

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

export const within = (work, ms) => {
  let timer;
  return Promise.race([work, new Promise((resolve) => { timer = setTimeout(resolve, Math.max(0, ms), null); })]).finally(() => clearTimeout(timer));
};

// The client of the service that holds a post.
async function publisherOf(ctx, provider) {
  const client = await clientOf(ctx, provider);
  if (!client) throw fail(`Connect ${nameOf(provider)} again to change this post.`, 422, "not-connected");
  return client;
}

// A post goes out through one service: the one every chosen account publishes with.
async function serviceFor(ctx, project, targets) {
  await learnRights(ctx, project);
  const publishers = await publishing(ctx, project);
  const accounts = await listAccounts(ctx, project);
  const able = targets.map((target) => { const account = accounts.find(({ id }) => id === target.id) || {}; return { target, services: publishers.serving(account), readOnly: publishers.readOnly(account) }; });
  const unpublished = targets.find(({ network }) => byHand(network));
  if (unpublished) throw fail(`Social cannot publish on ${NETWORKS[unpublished.network].label}: this post stays a draft. Take off ${atHandle(unpublished.handle)} to schedule the rest.`, 422, "accounts");
  const closed = able.find(({ services, readOnly }) => !services.length && readOnly);
  if (closed) throw fail(`The ${nameOf(closed.readOnly)} key of @${closed.target.handle} only reads figures. ${providerOf(closed.readOnly).publishHint}`, 422, "accounts");
  if (!publishers.ids.length) throw fail("Connect a service that publishes posts first, in Connections.", 422, "not-connected");
  const loose = able.find(({ services }) => !services.length);
  if (loose) throw fail(`Link @${loose.target.handle} (${NETWORKS[loose.target.network].label}) to its account in ${list.format(publishers.ids.map(nameOf))} first, in Accounts.`, 400, "accounts");
  const chosen = [...new Set(able.map(({ services }) => services[0]))];
  const provider = chosen.length === 1 ? chosen[0] : chosen.find((id) => able.every(({ services }) => services.includes(id)));
  if (!provider) throw fail(`These accounts publish through different services (${chosen.map(nameOf).join(", ")}). Make one post for each service.`, 400, "accounts");
  return { provider, targets: targets.map((target) => ({ ...target, link: accounts.find(({ id }) => id === target.id).links[provider] })) };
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

const detailsOf = ({ name, size, thumb }) => ({ ...(name ? { name: String(name).slice(0, 120) } : {}), ...(Number.isFinite(size) && size > 0 ? { size } : {}), ...(isThumbId(thumb) ? { thumb } : {}) });
function readReference({ type, file, name, size, thumb }) {
  if (typeof file !== "string" || file.length > FILE_NAME_MAX || !["image", "video", "gif"].includes(type)) throw fail("Choose this file again.", 400, "media");
  return { type, file, ...detailsOf({ name: name || file, size, thumb }) };
}

function readMedia(items) {
  if (!Array.isArray(items)) return [];
  if (items.length > MEDIA_MAX) throw fail(`A post can hold ${MEDIA_MAX} files.`, 400, "media");
  return items.map(({ type, url, file, name, size, thumb } = {}) => {
    // A file of the project's shared files has no address until the post is scheduled.
    if (!url && file) return readReference({ type, file, name, size, thumb });
    let address;
    try { address = new URL(String(url).trim()); } catch { address = null; }
    if (address?.protocol !== "https:" || address.username || address.href.length > 2000) throw fail("Media links must start with https://.", 400, "media");
    if (!MEDIA_TYPES.includes(type)) throw fail("Choose the type of each file.", 400, "media");
    return { type, url: address.href, ...detailsOf({ name, size, thumb }) };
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
    return account ? { id, network: account.network, handle: account.handle, link: (before?.provider && account.links[before.provider]) || null } : before?.targets.find((item) => item.id === id);
  }).filter(Boolean);
  // A network the project has no account on yet: a tag, until one of its accounts is chosen.
  const tagged = NETWORK_IDS.filter((network) => Array.isArray(body.networks) && body.networks.includes(network) && !targets.some((target) => target.network === network));
  targets.push(...tagged.map((network) => ({ id: null, network, handle: null, link: null })));
  const text = String(body.text || "").replace(/\r\n/g, "\n").trimEnd();
  if (text.length > TEXT_MAX) throw fail("This text is too long.", 400, "text");
  return { text, targets, media: readMedia(body.media), at: readTime(body.at), timezone: readTimezone(body.timezone), options: readOptions(body.options) };
}

function checkReady(post, now, { consent, accounts }) {
  if (!post.targets.length) throw fail("Choose at least one account.", 400, "accounts");
  const loose = post.targets.filter(({ id, handle }) => !id && !handle).map(({ network }) => network);
  const missing = loose.filter((network) => !accounts.some((account) => account.network === network));
  if (missing.length) throw fail(`${all.format(missing.map((network) => NETWORKS[network].label))} ${missing.length > 1 ? "have" : "has"} no account yet. Publishing needs one: add it in Accounts. Until then this post stays a draft.`, 400, "accounts");
  if (loose.length) throw fail(`Choose at least one account for ${all.format(loose.map((network) => NETWORKS[network].label))}.`, 400, "accounts");
  if (!post.text.trim() && !post.media.length) throw fail("Write a text or add a file.", 400, "text");
  if (!post.at) throw fail("Choose a date and a time.", 400, "at");
  if (Date.parse(post.at) < now + LEAD_MS) throw fail("Choose a time at least 5 minutes from now.", 400, "at");
  if (Date.parse(post.at) > now + AHEAD_MAX_MS) throw fail("Choose a date within a year.", 400, "at");
  if (post.options.tiktok !== "inbox" && post.targets.some(({ network }) => network === "tiktok") && consent !== true) throw fail("Confirm that you agree to publish this post on TikTok.", 400, "consent");
}

const draftIssue = (post) => (post.text || post.media.length || post.targets.length ? null : fail("Write a text, add a file or choose where to publish.", 400, "text"));

// What the page shows. The services' own ids stay on the server.
export function publicPost({ provider, id, text, media, options, at, status, targets, results = [], unsure, note, external, isThere = null }) {
  return {
    id, text, media: media.map((item) => ({ ...item, thumb: thumbOf(item) })), options: options || null, at, status, unsure: Boolean(unsure), note: note || null, external: external === true, service: provider ? nameOf(provider) : null, isThere: status === "scheduled" ? isThere : null,
    targets: targets.map((target) => {
      const result = target.link ? results.find(({ link }) => link === target.link) : null;
      return { id: target.id || null, network: target.network, label: NETWORKS[target.network].label, handle: target.handle || null, status: result?.status || null, url: result?.url || null, error: result?.error || null };
    }),
  };
}

// What the service says about a post it holds wins over the copy kept here.
const adopt = (post, remote) => ({
  ...post, remoteId: remote.remoteId, status: remote.status, at: remote.at || post.at, text: remote.text || post.text, results: remote.results,
  // Links the service copied to its own storage are the same files: they keep their name and preview.
  media: remote.media.length === post.media.length ? remote.media.map((item, index) => ({ ...post.media[index], ...item })) : remote.media.length ? remote.media : post.media,
  unsure: null, note: remote.note || null, isThere: remote.isThere ?? null,
});
const gone = (post, note = null) => ({ ...post, status: "cancelled", provider: null, remoteId: null, results: [], unsure: null, note });

function readWindow({ from, to }) {
  const [start, end] = [readTime(from), readTime(to)];
  if (!start || !end || !(Date.parse(end) > Date.parse(start)) || Date.parse(end) - Date.parse(start) > WINDOW_MAX_MS) throw fail("Choose a shorter period.");
  return { from: start, to: end, has: ({ at }) => at >= start && at < end };
}

// What the calendar and its editor need to know about an account.
export const publicAccount = (account, publishers) => {
  const [service = null] = publishers.serving(account);
  return { id: account.id, network: account.network, label: NETWORKS[account.network].label, handle: account.handle, linked: Boolean(service), service: service && nameOf(service), late: isHeldHere(service) && !providerOf(service).timeNote, timeNote: providerOf(service)?.timeNote || null, filesNote: service && !storageFor(publishers, service) ? throughProject(nameOf(service)) : null };
};
export const abilities = ({ ids, connected }) => ({ connected: ids.length > 0, uploads: connected.some((id) => providerOf(id).can.includes("media")) });

// The same publication told twice: by a service and by the agents, whose clocks differ a little once it is out.
const NEAR_MS = { automatic: 60_000, published: 5 * 60_000 };
const sameTarget = (a, b) => a.network === b.network && a.handle && b.handle && sameHandle(a.handle, b.handle);
const isSame = (entry, post) => ["scheduled", "approval", "publishing", "published", "failed"].includes(post.status) && post.targets.some((target) => (target.url && target.url === entry.targets[0].url)
  || (sameTarget(target, entry.targets[0]) && Math.abs(Date.parse(post.at) - Date.parse(entry.at)) < NEAR_MS[entry.status]));

// What the file of the project's agents says of the accounts followed here: the posts their automations will publish and, with `recent`, those already out. Read only.
function fromAgents(file, accounts, window, recent) {
  const entry = (item, status, text) => accounts.filter((account) => window.has(item) && matchesOf(account, [item]).length).slice(0, 1).map((account) => ({
    id: `agents-${createHash("sha256").update(JSON.stringify([status, account.id, item.at, text, item.url])).digest("hex").slice(0, 20)}`,
    text, media: [], options: null, at: item.at, status, unsure: false, note: null, external: true, service: null, agents: true, automation: item.automation || null, link: status === "automatic" ? item.url : null, format: item.format,
    targets: [{ id: account.id, network: account.network, label: NETWORKS[account.network].label, handle: account.handle, status: null, url: status === "published" ? item.url : null, error: null }],
  }));
  const entries = [...file.planned.flatMap((item) => entry(item, "automatic", item.title)), ...(recent ? file.posts.flatMap((item) => entry(item, "published", item.text)) : [])];
  return [...new Map(entries.map((item) => [item.id, item])).values()];
}

async function view(ctx, project, window, { external = [], file = null, recent = false } = {}) {
  const publishers = await publishing(ctx, project);
  const posts = await readPosts(ctx, project);
  const accounts = await listAccounts(ctx, project);
  const held = [...posts.filter((post) => post.at && window.has(post)), ...external].map(publicPost);
  const told = file ? fromAgents(file, accounts, window, recent).filter((entry) => !held.some((post) => isSame(entry, post))) : [];
  return {
    posts: [...held, ...told].sort((a, b) => a.at.localeCompare(b.at)),
    undated: posts.filter(({ at }) => !at).sort((a, b) => b.updatedAt - a.updatedAt).map(publicPost),
    accounts: accounts.map((account) => publicAccount(account, publishers)),
    ...abilities(publishers),
  };
}

export async function calendar(ctx, query) {
  const window = readWindow(query);
  return view(ctx, query.project, window, { file: await readFile(ctx, query.project) });
}

export async function syncCalendar(ctx, query) {
  const window = readWindow(query);
  await learnRights(ctx, query.project);
  const [{ external, error }, file] = await Promise.all([readPublishers(ctx, query.project, window), readFile(ctx, query.project)]);
  return { ...(await view(ctx, query.project, window, { external, file, recent: true })), error: error || file?.error || null };
}

const PLANNED = ["scheduled", "approval", "publishing"];
const isHeld = ({ provider, remoteId, unsure, status }) => provider && (unsure || (remoteId && PLANNED.includes(status)));

// The posts still to come of a project, counted by the connection that holds them. `only` keeps a part of them.
export async function heldPosts(ctx, project, only = () => true) {
  const held = new Map();
  for (const { provider } of (await readPosts(ctx, project)).filter((post) => isHeld(post) && only(post))) held.set(provider, (held.get(provider) || 0) + 1);
  return held;
}

// The posts of one account already handed to a service: they go out even when the account leaves the project.
export const heldFor = async (ctx, project, id) => (await readPosts(ctx, project)).filter((post) => isHeld(post) && post.targets.some((target) => target.id === id)).length;

// Reads the period again from every connection that publishes for this project: states, moves made there, and posts created there for these accounts.
// A connection the project left still holds the posts already handed to it: only those are asked, one by one.
export async function readPublishers(ctx, project, window) {
  const { ids: used } = await publishing(ctx, project);
  const left = [...(await heldPosts(ctx, project)).keys()].filter((id) => !used.includes(id));
  const clients = await Promise.all(left.map((id) => clientOf(ctx, id)));
  const replies = await Promise.all([...used.map((id) => readPublisher(ctx, project, window, id)), ...left.filter((_, index) => clients[index]).map((id) => readPublisher(ctx, project, window, id, { heldOnly: true }))]);
  return { external: replies.flatMap(({ external }) => external), error: replies.find(({ error }) => error)?.error || null };
}

// What a service says of several posts, as a Map: in one request when it can, otherwise one after the other.
async function readMany(client, remoteIds) {
  if (client.several) return remoteIds.length ? client.several(remoteIds) : new Map();
  const found = new Map();
  for (const remoteId of remoteIds) found.set(remoteId, await client.one(remoteId));
  return found;
}

async function readPublisher(ctx, project, window, provider, { heldOnly = false } = {}) {
  const name = nameOf(provider);
  const publisher = await publisherOf(ctx, provider);
  const accounts = await listAccounts(ctx, project);
  const before = (await readPosts(ctx, project)).filter((post) => post.provider === provider);
  const inWindow = before.filter((post) => post.remoteId && window.has(post));
  const links = heldOnly ? [] : [...new Set([...accounts.map((account) => account.links[provider]), ...inWindow.flatMap(({ targets }) => targets.map(({ link }) => link))].filter(Boolean))];
  const own = before.map(({ remoteId }) => remoteId).filter(Boolean);
  const lost = [];
  // Posts asked by their id: the answer is theirs, even when the service now holds only a part of them.
  const asked = new Map();
  let remote = [];
  let error = null;
  try {
    const done = await within((async () => {
      remote = links.length ? await publisher.list(links, window.from, window.to, { own }) : [];
      const listed = new Set(remote.map(({ remoteId }) => remoteId));
      // Not in the list any more: moved to another period, or deleted there.
      const absent = inWindow.filter(({ remoteId, status }) => !listed.has(remoteId) && !SETTLED.includes(status)).slice(0, MISSING_MAX);
      const replies = await readMany(publisher, absent.map(({ remoteId }) => remoteId));
      for (const post of absent) {
        const found = replies.get(post.remoteId);
        if (found) asked.set(post.id, found); else lost.push(post.id);
      }
      for (const post of before.filter(({ unsure, remoteId }) => unsure && !remoteId).slice(0, MISSING_MAX)) {
        const found = remote.find(({ ownId }) => ownId === post.id) || await publisher.find(post.id);
        if (found) asked.set(post.id, found); else if (Date.now() - post.unsure > UNSURE_MS) lost.push(post.id);
      }
      return true;
    })(), ROUTE_MS);
    if (!done) error = `${name} took too long to answer. The calendar shows the last known state.`;
  } catch (failure) {
    // What the service said last time is better than posts that disappear.
    remote = failure.known || remote;
    error = failure.statusCode && failure.code !== "down" && (failure.code !== "busy" || failure.explained) ? failure.message : `${name} did not answer. The calendar shows the last known state.`;
  }

  const mine = new Map(asked);
  for (const item of remote) {
    const post = before.find(({ id, remoteId, unsure }) => remoteId === item.remoteId || (id === item.ownId && (unsure || remoteId)));
    if (post && !mine.has(post.id)) mine.set(post.id, item);
  }
  const oldest = new Date(Date.now() - KEPT_MS).toISOString();
  await exclusive(postsKey(project), async () => {
    const posts = await readPosts(ctx, project);
    const next = posts.filter((post) => !(SETTLED.includes(post.status) && post.at && post.at < oldest)).map((post) => {
      const known = before.find(({ id }) => id === post.id);
      // Changed while the service was answering: that change is newer.
      if (!known || known.updatedAt !== post.updatedAt) return post;
      if (mine.has(post.id)) return adopt(post, mine.get(post.id));
      if (lost.includes(post.id)) return post.remoteId ? gone(post, `Deleted in ${name}.`) : { ...post, provider: null, unsure: null, note: null };
      return post;
    });
    if (JSON.stringify(next) !== JSON.stringify(posts)) await ctx.storage.set(postsKey(project), { posts: next });
  });
  const current = await readPosts(ctx, project);
  const known = new Set(current.flatMap((post) => [post.id, ...(post.provider === provider ? [post.remoteId, ...publisher.parts?.(post.remoteId) || []] : [])]).filter(Boolean));
  const external = remote.filter((item) => !known.has(item.remoteId) && !known.has(item.ownId) && item.at && window.has(item)).map((item) => ({
    ...item, provider, id: `${provider}-${item.remoteId}`, external: true,
    targets: item.results.map(({ link, network }) => ({ network, link, handle: accounts.find((account) => account.links[provider] === link)?.handle || null })),
  }));
  return { external, error };
}

export const postsProjects = async (ctx) => (await ctx.storage.list()).filter((key) => key.startsWith("posts.")).map((key) => key.slice("posts.".length));

// Posts of one account still to come, latest first. A dated draft counts: the preview shows what it would look like.
export const plannedFor = async (ctx, project, account, now) => (await readPosts(ctx, project))
  .filter((post) => post.at > now && ["draft", "scheduled", "approval", "publishing"].includes(post.status) && post.targets.some(({ id }) => id === account.id));

export async function storedMedia(ctx, project = null) {
  const lists = await Promise.all((project ? [project] : await postsProjects(ctx)).map((id) => readPosts(ctx, id)));
  return lists.flat().flatMap(({ media }) => media);
}

const unlessDeleted = (error) => { if (error.statusCode !== 404) throw error; };

// Reads the result of the posts whose time has come. Returns every post of the project.
export async function checkDue(ctx, project, now = Date.now()) {
  const due = (await readPosts(ctx, project)).filter((post) => post.remoteId && !SETTLED.includes(post.status) && post.at && Date.parse(post.at) <= now).slice(0, DUE_MAX);
  const replies = new Map();
  for (const provider of new Set(due.map((post) => post.provider))) {
    const client = await clientOf(ctx, provider);
    const ids = due.filter((post) => post.provider === provider).map(({ remoteId }) => remoteId);
    // Its key was deleted, and nobody else has the post. One its service already had goes out, and nobody here can tell.
    if (!client && isHeldHere(provider)) for (const post of due.filter((item) => item.provider === provider && !item.isThere)) replies.set(`${provider} ${post.remoteId}`, { ...post, status: "failed", results: post.targets.map(({ link, network }) => ({ link, network, status: "failed", url: null, error: `${nameOf(provider)} is not connected any more.` })) });
    // No answer, or the service is disconnected: that is no result, and the next check asks again.
    for (const part of client?.several ? [ids] : client ? ids.map((id) => [id]) : []) {
      try { for (const [remoteId, remote] of await readMany(client, part)) replies.set(`${provider} ${remoteId}`, remote); } catch { /* asked again next time */ }
    }
  }
  for (const before of due) {
    const remote = replies.get(`${before.provider} ${before.remoteId}`);
    if (remote) await mutate(ctx, project, before.id, (post) => (post.updatedAt === before.updatedAt ? adopt(post, remote) : post)).catch(unlessDeleted);
  }
  return readPosts(ctx, project);
}

// A key was deleted: the calendar keeps what was known then of the posts its service has, or may have. Nobody can ask later.
export async function keepLeft(ctx, provider, left) {
  if (!left.length) return;
  const known = new Map(left.map((remote) => [remote.remoteId, remote]));
  for (const project of await postsProjects(ctx)) {
    for (const { id } of (await readPosts(ctx, project)).filter((post) => post.provider === provider && !SETTLED.includes(post.status) && known.has(post.remoteId))) {
      await mutate(ctx, project, id, (post) => (post.provider === provider && known.has(post.remoteId) ? adopt(post, known.get(post.remoteId)) : post)).catch(unlessDeleted);
    }
  }
}

export const saveTold = (ctx, project, id) => mutate(ctx, project, id, (post) => ({ ...post, told: true })).catch(unlessDeleted);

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

export const getPost = async (ctx, id, project) => ({ post: publicPost(await one(ctx, project, id)) });

// Gives a post another time and nothing else. A planned post moves in its service too; its content was already agreed on.
export const movePost = (ctx, id, { project, at } = {}) => exclusive(`post:${id}`, async () => {
  const post = await one(ctx, project, id);
  if (!EDITABLE.includes(post.status)) throw fail("This post can no longer be changed.", 409);
  const time = readTime(at);
  if (!time) throw fail("Choose a date and a time.", 400, "at");
  if (post.status === "draft") return { post: publicPost(await mutate(ctx, project, id, (item) => ({ ...item, at: time }))) };
  return hand(ctx, project, { ...post, at: time }, true);
});

// Saves a draft, or changes a planned post in its service too. Text, accounts and time can all change until it is published.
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

const shownIssues = (issues) => issues.map(({ network, message }) => ({ label: NETWORKS[network]?.label || null, message }));

// Gives the post to its service. Returns { post } once it is planned there, or { issues } when a network would refuse it, with `unsent` when files of the project have no address yet.
async function hand(ctx, project, asked, consent) {
  const started = Date.now();
  const left = () => started + ROUTE_MS - Date.now();
  checkReady(asked, started, { consent, accounts: await listAccounts(ctx, project) });
  // A post already sent, or maybe sent, stays with its service.
  const held = asked.remoteId || asked.unsure ? asked.provider : null;
  if (held) {
    const loose = asked.targets.find(({ link }) => !link);
    if (loose) throw fail(`Link @${loose.handle} (${NETWORKS[loose.network].label}) to its account in ${nameOf(held)} first, in Accounts. This post is already there.`, 400, "accounts");
  }
  const wanted = held ? asked : { ...asked, ...await serviceFor(ctx, project, asked.targets) };
  const { provider } = wanted;
  const name = nameOf(provider);
  // Everything else is right: the page sends these files with POST /media, saves their addresses, then asks again.
  // A service that sends a file itself keeps its name until then.
  const publisher = await publisherOf(ctx, provider);
  const unsent = wanted.media.filter((item) => !item.url && !publisher.takesFile?.(item));
  if (unsent.length && storageFor(await publishing(ctx, project), provider)) return { unsent: true, issues: unsent.map((item) => ({ label: null, message: `${item.name} was not sent to ${name} yet. Open this post in the calendar and schedule it there.` })) };
  const issues = await within(publisher.check(wanted), CHECK_MS);
  if (issues?.length) return { issues: shownIssues(issues) };
  let { remoteId } = wanted;
  // An earlier attempt had no clear answer: look for its post before sending another.
  if (!remoteId && wanted.unsure) {
    const search = await within(publisher.find(wanted.id).then((found) => ({ found })), left());
    if (!search) throw fail(`${name} took too long to answer. Try again in a minute.`, 502);
    remoteId = search.found?.remoteId || null;
  }
  // Written before the request, so a request cut off in the middle is never forgotten.
  if (!remoteId) await mutate(ctx, project, wanted.id, (post) => ({ ...post, provider, targets: wanted.targets, unsure: Date.now() }));
  const attempt = `${wanted.id}.${createHash("sha256").update(JSON.stringify([wanted.text, wanted.media, wanted.targets, wanted.at, wanted.options])).digest("hex").slice(0, 24)}`;
  try {
    const remote = await within(remoteId ? publisher.change({ ...wanted, project, remoteId }) : publisher.schedule({ ...wanted, project }, attempt), left());
    if (!remote) throw fail("", 502, "unsure");
    return { post: publicPost(await mutate(ctx, project, wanted.id, (post) => adopt({ ...post, ...wanted }, remote))) };
  } catch (error) {
    if (error.code === "unsure") throw fail(`${error.reason ? `${error.reason.message} ` : ""}${name} did not confirm ${error.reason ? "the rest of " : ""}this change. Check the calendar in a minute before trying again.`, error.statusCode, "unsure");
    if (!remoteId) await mutate(ctx, project, wanted.id, (post) => ({ ...post, provider: null, unsure: null }));
    // A service that only checks a post when it arrives gives its reasons here.
    if (error.issues) return { issues: shownIssues(error.issues) };
    throw error;
  }
}

// Cancels in the service first: the post is only shown as cancelled once the service no longer holds it.
export const cancelPost = (ctx, id, { project } = {}) => exclusive(`post:${id}`, async () => {
  const post = await one(ctx, project, id);
  if (post.status !== "scheduled") throw fail("Only a scheduled post can be cancelled.", 409);
  const done = await within((await publisherOf(ctx, post.provider)).cancel(post.remoteId).then(() => true), ROUTE_MS);
  if (!done) throw fail(`${nameOf(post.provider)} did not confirm the cancellation. Check the calendar in a minute.`, 502, "unsure");
  const late = Date.parse(post.at) - Date.now() < (post.targets.some(({ network }) => network === "youtube") ? 15 * 60_000 : 60_000);
  return { post: publicPost(await mutate(ctx, project, id, (item) => gone(item, late ? "Cancelled just before its time: check the networks." : null))) };
});

export const deletePost = (ctx, id, project) => exclusive(`post:${id}`, async () => {
  const post = await one(ctx, project, id);
  if (post.unsure) throw fail(`${nameOf(post.provider)} has not confirmed this post yet. Wait for the calendar to update, then try again.`, 409);
  if (["scheduled", "publishing", "approval"].includes(post.status)) throw fail("Cancel this post before deleting it.", 409);
  if (post.status === "published" || post.results?.some(({ status }) => status === "published")) throw fail("A published post stays in the calendar.", 409);
  // A post the service still holds would come back with the next update.
  if (post.remoteId) await (await publisherOf(ctx, post.provider)).cancel(post.remoteId);
  await mutate(ctx, project, id, () => null);
  return { ok: true };
});
