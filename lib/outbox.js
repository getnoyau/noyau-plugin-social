// Planned posts of a service that cannot plan them itself: kept here, and sent when their time comes by the background check of the posts.
// Such a service has `holds: true`. A post is sent once: when its answer is not clear, it is reported and never sent again.
import { randomUUID } from "node:crypto";
import { fail } from "./errors.js";
import { exclusive } from "./queue.js";

// Later than this, the moment has passed: a post meant for the morning does not go out in the evening.
export const LATE_MS = 6 * 3_600_000;
const STUCK_MS = 15 * 60_000;
const KEPT_MS = 30 * 86_400_000;
const EACH_RUN = 20;
// The check of the posts runs every 15 minutes: a post is made ready in the run before its time.
const AHEAD_MS = 20 * 60_000;
// Noyau stops a run after 10 minutes, and one file can take 5: past this, nothing long is started and the next run goes on.
const RUN_MS = 4 * 60_000;

// A file: its address, or its name in the project's shared files.
const refOf = ({ type, url, file }) => ({ type, ...(url ? { url } : { file }) });
const keyOf = (service) => `${service}.outbox`;
export const forgetOutbox = (ctx, service) => ctx.storage.delete(keyOf(service));

// `ready()` gives the ids of the accounts the key can publish to now. `send(link, post)` → { url }, or an error with a `code`:
// "busy" when nothing was sent and it can be tried again, "unsure" when the post may exist. With `explained`, it is about this post alone, and its message is told if it becomes too late.
// `prepare(link, post, before, { save, until, now })`, for a service that wants the files first: it goes on from what `save` kept, waits until `until` at most, and says whether the post is ready. It publishes nothing, so it can run again.
export function outbox(ctx, { id: service, name, ready, send, prepare = null }) {
  const key = keyOf(service);
  const read = async () => (await ctx.storage.get(key)) || {};
  const change = (work) => exclusive(`${key}/${ctx.profile?.id}`, async () => {
    const now = Date.now();
    const all = await read();
    const reply = work(all);
    await ctx.storage.set(key, Object.fromEntries(Object.entries(all).filter(([, { doneAt }]) => !doneAt || now - doneAt < KEPT_MS)));
    return reply;
  });
  const shown = ({ id, status, text, at, media, results }) => ({ remoteId: id, ownId: id, status, text, at, media: media.map(refOf), results: results.map((result) => ({ ...result })) });
  const unsure = `${name} did not confirm this post. Look at the account before you send it again: it may be there.`;

  // `rev`: what was made ready for an earlier version of a post is never published.
  const plan = ({ id, text, at, media, targets, project = null }) => ({ id, rev: randomUUID(), project, status: "scheduled", text, at: new Date(at).toISOString(), media: media.map(refOf), results: targets.map(({ link, network }) => ({ link, network, status: "pending", url: null, error: null })) });
  const editable = (entry) => {
    if (!entry) throw fail(`${name} no longer has this post.`, 404, "gone");
    if (entry.status !== "scheduled") throw fail("This post is already published or being published.", 409, "published");
  };
  const settle = (entry, error = null) => {
    for (const result of entry.results) if (result.status !== "published") Object.assign(result, { status: "failed", error: result.error || error });
    entry.status = entry.results.every(({ status }) => status === "published") ? "published" : "failed";
    entry.doneAt = Date.now();
  };
  // `rev`: only this version of the post, when it could have been changed in the meantime.
  const stop = (id, message, rev = null) => change((all) => { if (all[id]?.status === "scheduled" && (!rev || all[id].rev === rev)) settle(all[id], message); });

  // True once every account can receive the post. Before its time, a failure is only tried again.
  async function makeReady(post, now, until) {
    if (!prepare) return true;
    const isDue = Date.parse(post.at) <= now;
    let isReady = true;
    for (const { link } of post.results.filter(({ status }) => status !== "published")) {
      const save = (state) => change((all) => { if (all[post.id]?.rev === post.rev) all[post.id].prepared = { ...all[post.id].prepared, [link]: state }; });
      try { isReady = await prepare(link, post, post.prepared?.[link] || null, { save, until, now }) && isReady; } catch (failure) {
        if (!failure.statusCode) throw failure;
        isReady = false;
        if (failure.code === "busy") { if (failure.explained) await change((all) => { if (all[post.id]?.rev === post.rev) all[post.id].reason = failure.message; }); }
        else if (isDue) { await stop(post.id, failure.message, post.rev); return false; }
      }
    }
    return isReady;
  }

  async function publish(id, now, rev) {
    // Written before anything is sent, so a run cut off in the middle never sends it twice.
    const post = await change((all) => {
      const entry = all[id];
      if (entry?.status !== "scheduled" || entry.rev !== rev || Date.parse(entry.at) > now) return null;
      Object.assign(entry, { status: "publishing", startedAt: now });
      return structuredClone(entry);
    });
    if (!post) return true;
    let sent = false;
    for (const { link } of post.results.filter(({ status }) => status !== "published")) {
      let result;
      // `note`: published, but not as asked.
      try { const { url, note } = await send(link, post); result = { status: "published", url: url || null, error: note || null }; sent = true; } catch (failure) {
        if (failure.code === "busy" && !sent) { await change((all) => { Object.assign(all[id], { status: "scheduled", ...(failure.explained ? { reason: failure.message } : {}) }); }); return failure.explained === true; }
        result = { status: "failed", url: null, error: failure.code === "unsure" || !failure.statusCode ? unsure : failure.message };
      }
      await change((all) => { Object.assign(all[id].results.find((item) => item.link === link), result); });
    }
    await change((all) => { settle(all[id]); });
    return true;
  }

  return {
    schedule: (post) => change((all) => {
      if (all[post.id] && all[post.id].status !== "scheduled") editable(all[post.id]);
      all[post.id] = plan(post);
      return shown(all[post.id]);
    }),
    change: (post) => change((all) => { editable(all[post.remoteId]); all[post.remoteId] = plan({ ...post, id: post.remoteId }); return shown(all[post.remoteId]); }),
    cancel: (id) => change((all) => {
      if (["publishing", "published"].includes(all[id]?.status)) editable(all[id]);
      delete all[id];
    }),
    find: async (id) => { const entry = (await read())[id]; return entry ? shown(entry) : null; },
    one: async (id) => { const entry = (await read())[id]; return entry ? shown(entry) : null; },
    list: async (links, from, to) => Object.values(await read()).filter(({ at, results }) => at >= from && at < to && results.some(({ link }) => links.includes(link))).map(shown),

    // Sends what is due.
    async flush(now = Date.now()) {
      const all = Object.values(await read());
      if (all.some(({ status, startedAt }) => status === "publishing" && now - startedAt > STUCK_MS)) await change((entries) => { for (const entry of Object.values(entries)) if (entry.status === "publishing" && now - entry.startedAt > STUCK_MS) settle(entry, unsure); });
      const until = Date.now() + RUN_MS;
      const due = all.filter(({ status, at }) => status === "scheduled" && Date.parse(at) <= now + (prepare ? AHEAD_MS : 0)).sort((a, b) => a.at.localeCompare(b.at)).slice(0, EACH_RUN);
      const late = due.filter(({ at }) => now - Date.parse(at) > LATE_MS);
      for (const { id, reason } of late) await stop(id, `${reason ? `${reason} ` : ""}Noyau could not publish it at its time, and that was too long ago to send it now.`);
      const current = due.filter((post) => !late.includes(post));
      if (!current.length) return;
      let links;
      // Asked first: a network that is away, or a key that ended, is known before anything is sent.
      try { links = await ready(); } catch (failure) {
        if (!failure.statusCode) throw failure;
        if (!["busy", "down"].includes(failure.code)) for (const { id, at } of current) if (Date.parse(at) <= now) await stop(id, failure.message);
        return;
      }
      for (const post of current) {
        const isDue = Date.parse(post.at) <= now;
        if (post.results.some(({ link }) => !links.includes(link))) { if (isDue) await stop(post.id, `This ${name} connection no longer gives access to this account.`); continue; }
        if (prepare && Date.now() > until) return;
        if (!await makeReady(post, now, isDue ? until : 0) || !isDue) continue;
        if (!await publish(post.id, now, post.rev)) return;
      }
    },
  };
}
