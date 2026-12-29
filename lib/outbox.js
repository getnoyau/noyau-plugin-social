// Planned posts of a service that cannot plan them itself: kept here, and sent when their time comes by the background check of the posts.
// Such a service has `holds: true`. One that plans some posts itself gets them ahead of their time, so that they go out when this computer is off: `there` below.
// A post is sent once: when its answer is not clear, it is reported and never sent again.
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
// How long a post that was handed over is asked for once its time has come.
const AWAITED_MS = 3 * 86_400_000;
// The same for one the service never confirmed: its owner has to look sooner.
const UNCONFIRMED_MS = 3_600_000;

// A file: its address, or its name in the project's shared files.
const refOf = ({ type, url, file }) => ({ type, ...(url ? { url } : { file }) });
// Whether the service itself has the post, for every account still waiting.
const isThere = (results, held = {}) => results.every(({ link, status }) => status !== "pending" || Boolean(held[link] && !held[link].unconfirmed));
// Whether the service may have the post of an account: it has it, or its answer was lost.
const mayBeThere = ({ held, asked }, link) => Boolean(held?.[link] || asked?.[link]);
const keyOf = (service) => `${service}.outbox`;
export const forgetOutbox = (ctx, service) => ctx.storage.delete(keyOf(service));
const unsureOf = (name) => `${name} did not confirm this post. Look at the account before you send it again: it may be there.`;
const shownOf = ({ id, status, text, at, media, results }) => ({ remoteId: id, ownId: id, status, text, at, media: media.map(refOf), results: results.map((result) => ({ ...result })) });
// The key is leaving. The posts the service already has are kept, it will publish them. One it may have is never sent again, and its owner is told to look. Returns what is known of these posts.
export const keepThere = (ctx, service, name) => exclusive(`${keyOf(service)}/${ctx.profile?.id}`, async () => {
  const kept = Object.values((await ctx.storage.get(keyOf(service))) || {}).filter((entry) => {
    if (entry.doneAt || (entry.status === "scheduled" && isThere(entry.results, entry.held))) return true;
    const isSending = entry.status === "publishing";
    const pending = entry.results.filter(({ status }) => status === "pending");
    if (!isSending && !pending.some(({ link }) => mayBeThere(entry, link))) return false;
    for (const result of pending) Object.assign(result, { status: "failed", error: isSending || mayBeThere(entry, result.link) ? unsureOf(name) : `${name} is not connected any more.` });
    Object.assign(entry, { status: "failed", doneAt: Date.now() });
    return true;
  });
  await ctx.storage.set(keyOf(service), Object.fromEntries(kept.map((entry) => [entry.id, entry])));
  return kept.map((entry) => ({ ...shownOf(entry), isThere: isThere(entry.results, entry.held) }));
});

// `ready()` gives the ids of the accounts the key can publish to now. `send(link, post)` → { url }, or { held } when the service has it and will only publish it a little later, or an error with a `code`:
// "busy" when nothing was sent to this account and it can be tried again, "unsure" when the post may exist. With `explained`, it is about this post alone, and its message is told if it becomes too late.
// `prepare(link, post, before, { save, until, now })`, for a service that wants the files first: it goes on from what `save` kept, waits until `until` at most, and says whether the post is ready. It publishes nothing, so it can run again.
// `there`: { takes(post, now), place(link, post, asked, save), find(link, post, asked), look(link, held), remove(link, held) }, for a service that plans a post itself when `takes` says so.
//   `place` → { id, … }: what the service now holds. Its attempt is written with `save` first: after an unclear answer, `asked` holds it and `place` looks for the post before it makes another.
//   `find` → what `place` returns, or null when the service does not have it. With `unconfirmed`, the time it was asked for, the service has it and does not say whether it will publish it: it is not sent again.
//   `look` → { isChecked: true } once nothing can go wrong before its time, and { state: "waiting" | "published" | "gone" | "failed", url, message }. `remove` refuses a post that is already out.
export function outbox(ctx, { id: service, name, ready, send, prepare = null, there = null }) {
  const key = keyOf(service);
  const read = async () => (await ctx.storage.get(key)) || {};
  const change = (work) => exclusive(`${key}/${ctx.profile?.id}`, async () => {
    const now = Date.now();
    const all = await read();
    const reply = work(all);
    await ctx.storage.set(key, Object.fromEntries(Object.entries(all).filter(([, { doneAt }]) => !doneAt || now - doneAt < KEPT_MS)));
    return reply;
  });
  const shown = (entry) => ({ ...shownOf(entry), ...(there ? { isThere: isThere(entry.results, entry.held), note: entry.note || null } : {}) });
  const unsure = unsureOf(name);

  const tooLate = ({ reason }) => `${reason ? `${reason} ` : ""}Noyau could not publish it at its time, and that was too long ago to send it now.`;

  // `rev`: what was made ready for an earlier version of a post is never published.
  const plan = ({ id, text, at, media, targets, project = null }) => ({ id, rev: randomUUID(), project, status: "scheduled", text, at: new Date(at).toISOString(), media: media.map(refOf), results: targets.map(({ link, network }) => ({ link, network, status: "pending", url: null, error: null })) });
  const isHanding = (entry) => Boolean(entry?.handing) && Date.now() - entry.handing < STUCK_MS;
  const editable = (entry) => {
    if (!entry) throw fail(`${name} no longer has this post.`, 404, "gone");
    if (isHanding(entry)) throw fail(`${name} is receiving this post. Try again in a minute.`, 409, "busy");
    if (entry.status !== "scheduled" || entry.results.some(({ status }) => status === "published")) throw fail("This post is already published or being published.", 409, "published");
  };
  const settle = (entry, error = null) => {
    // One the service may have can be out: nobody is told to send it again.
    for (const result of entry.results) if (result.status === "pending") Object.assign(result, { status: "failed", error: mayBeThere(entry, result.link) ? unsure : error });
    entry.status = entry.results.every(({ status }) => status === "published") ? "published" : "failed";
    entry.doneAt = Date.now();
  };
  // `rev`: only this version of the post, when it could have been changed in the meantime.
  const stop = (id, message, rev = null) => change((all) => { if (all[id]?.status === "scheduled" && (!rev || all[id].rev === rev)) settle(all[id], message); });

  // A post the service holds: only its own state counts, whatever the delay.
  async function awaited(link, post, held, now) {
    const { state, url, message, isPlanned } = await there.look(link, held);
    if (state === "published") return { url };
    if (state === "gone") throw fail(`This post was deleted in ${name}.`, 409, "gone");
    if (state === "failed" || now - Date.parse(post.at) > AWAITED_MS) throw fail(message || `${name} did not publish this post.`, 422, "refused");
    if (held.unconfirmed && !isPlanned && now - Math.max(Date.parse(post.at), held.unconfirmed) > UNCONFIRMED_MS) throw fail(unsure, 502, "unsure");
    throw Object.assign(fail(`${name} has not published this post yet.`, 429, "busy"), { explained: true });
  }

  // What the service has of a post whose answer was lost, at its time.
  async function lookedFor(link, post, now) {
    const isOld = now - Date.parse(post.at) > AWAITED_MS;
    const found = await there.find(link, post, post.asked[link]).catch((failure) => { throw failure.statusCode && (failure.code !== "busy" || isOld) ? fail(unsure, 502, "unsure") : failure; });
    if (!found && now - Date.parse(post.at) > LATE_MS) throw fail(unsure, 502, "unsure");
    return found;
  }

  const release = (id, rev, more = {}) => change((all) => { if (all[id]?.rev === rev) { delete all[id].handing; Object.assign(all[id], more); } });
  // Only one at a time gives a post to the service or takes it back.
  const claim = (id, rev) => change((all) => {
    const entry = all[id];
    if (entry?.status !== "scheduled" || entry.rev !== rev || isHanding(entry)) return null;
    entry.handing = Date.now();
    return structuredClone(entry);
  });

  // Gives a post to the service, ahead of its time. A refusal is shown on the post, which stays here and is tried once more at its time.
  async function handOver({ id, rev }) {
    const post = await claim(id, rev);
    if (!post) return;
    let note = null;
    try {
      for (const { link } of post.results.filter((result) => result.status === "pending" && !post.held?.[result.link])) {
        const save = (state) => change((all) => { all[id].asked = { ...all[id].asked, [link]: state }; });
        const held = await there.place(link, post, post.asked?.[link] || null, save);
        await change((all) => { all[id].held = { ...all[id].held, [link]: held }; delete all[id].asked?.[link]; });
      }
    } catch (failure) {
      if (!failure.statusCode) { await release(id, rev); throw failure; }
      if (!["busy", "down", "unsure"].includes(failure.code)) note = `${name} did not take this post in advance: ${failure.message}`;
    }
    await release(id, rev, { note, ...(note ? { isKept: true } : {}) });
  }

  // A video is only read by the service once it has arrived. One it cannot use is said before its time.
  async function checkThere(post) {
    for (const [link, held] of Object.entries(post.held).filter(([, item]) => !item.isChecked)) {
      const { state, isChecked, message } = await there.look(link, held).catch((failure) => { if (!failure.statusCode) throw failure; return {}; });
      await change((all) => {
        const entry = all[post.id];
        if (entry?.rev !== post.rev || !entry.held?.[link]) return;
        if (isChecked) entry.held[link].isChecked = true;
        if (state === "failed") { delete entry.held[link]; Object.assign(entry, { isKept: true, note: message }); }
      });
    }
  }

  // Takes a post back before it is changed or cancelled. Nothing changes here until the service has confirmed.
  async function takeBack(id) {
    const before = (await read())[id];
    if (!there || before?.status !== "scheduled" || !Object.keys({ ...before.held, ...before.asked }).length) return;
    editable(before);
    const post = await claim(id, before.rev);
    if (!post) throw fail(`${name} is receiving this post. Try again in a minute.`, 409, "busy");
    try {
      for (const { link } of post.results) {
        const held = post.held?.[link] || (post.asked?.[link] ? await there.find(link, post, post.asked[link]) : null);
        if (held) await there.remove(link, held);
        await change((all) => { delete all[id].held?.[link]; delete all[id].asked?.[link]; });
      }
    } finally { await release(id, before.rev); }
  }
  // The service takes it within seconds. When this run cannot start, the next one does it.
  const soon = async (reply) => { if (there) await ctx.schedules.run("posts").catch(() => {}); return reply; };

  // True once every account can receive the post. Before its time, a failure is only tried again.
  async function makeReady(post, now, until) {
    if (!prepare) return true;
    const isDue = Date.parse(post.at) <= now;
    let isReady = true;
    for (const { link } of post.results.filter(({ status }) => status === "pending")) {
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
    let isWaiting = false;
    let isStopped = false;
    for (const { link } of post.results.filter(({ status }) => status === "pending")) {
      let result;
      // `note`: published, but not as asked.
      try {
        const held = post.held?.[link] || (post.asked?.[link] ? await lookedFor(link, post, now) : null);
        if (!held && now - Date.parse(post.at) > LATE_MS) throw fail(tooLate(post), 422, "late");
        const sent = await (held ? awaited(link, post, held, now) : send(link, post));
        // Sent, but not out yet: the service still works on it, and the next run asks.
        if (sent.held) { await change((all) => { all[id].held = { ...all[id].held, [link]: sent.held }; }); isWaiting = true; continue; }
        result = { status: "published", url: sent.url || null, error: sent.note || null };
      } catch (failure) {
        // This account waits for the next run. A service that is away is away for the others too.
        if (failure.code === "busy") {
          isWaiting = true;
          if (failure.explained) { await change((all) => { all[id].reason = failure.message; }); continue; }
          isStopped = true;
          break;
        }
        result = { status: "failed", url: null, error: failure.code === "unsure" || !failure.statusCode ? unsure : failure.message };
      }
      await change((all) => { Object.assign(all[id].results.find((item) => item.link === link), result); });
    }
    if (isWaiting) { await change((all) => { all[id].status = "scheduled"; }); return !isStopped; }
    await change((all) => { settle(all[id]); });
    return true;
  }

  return {
    schedule: async (post) => {
      await takeBack(post.id);
      return soon(await change((all) => {
        if (all[post.id] && all[post.id].status !== "scheduled") editable(all[post.id]);
        all[post.id] = plan(post);
        return shown(all[post.id]);
      }));
    },
    change: async (post) => {
      await takeBack(post.remoteId);
      return soon(await change((all) => { editable(all[post.remoteId]); all[post.remoteId] = plan({ ...post, id: post.remoteId }); return shown(all[post.remoteId]); }));
    },
    cancel: async (id) => {
      await takeBack(id);
      await change((all) => {
        if (["publishing", "published", "scheduled"].includes(all[id]?.status)) editable(all[id]);
        delete all[id];
      });
    },
    find: async (id) => { const entry = (await read())[id]; return entry ? shown(entry) : null; },
    one: async (id) => { const entry = (await read())[id]; return entry ? shown(entry) : null; },
    list: async (links, from, to) => Object.values(await read()).filter(({ at, results }) => at >= from && at < to && results.some(({ link }) => links.includes(link))).map(shown),

    // Sends what is due.
    async flush(now = Date.now()) {
      const all = Object.values(await read());
      if (all.some(({ status, startedAt }) => status === "publishing" && now - startedAt > STUCK_MS)) await change((entries) => { for (const entry of Object.values(entries)) if (entry.status === "publishing" && now - entry.startedAt > STUCK_MS) settle(entry, unsure); });
      const until = Date.now() + RUN_MS;
      const isFree = (entry) => entry.status === "scheduled" && !isHanding(entry);
      const isOver = (entry) => there && !entry.isKept && !isThere(entry.results, entry.held) && there.takes(entry, now);
      const isNew = (entry) => there && Object.values(entry.held || {}).some(({ isChecked }) => !isChecked);
      const due = all.filter((entry) => isFree(entry) && (isNew(entry) || Date.parse(entry.at) <= now + (prepare ? AHEAD_MS : 0) || isOver(entry))).sort((a, b) => a.at.localeCompare(b.at)).slice(0, EACH_RUN);
      const late = due.filter((entry) => now - Date.parse(entry.at) > LATE_MS && !entry.results.some(({ link, status }) => status === "pending" && mayBeThere(entry, link)));
      for (const post of late) await stop(post.id, tooLate(post));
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
        if ((prepare || there) && Date.now() > until) return;
        if (!isDue && isOver(post)) { await handOver(post); continue; }
        if (!isDue && isNew(post)) { await checkThere(post); continue; }
        if (!await makeReady(post, now, isDue ? until : 0) || !isDue) continue;
        if (!await publish(post.id, now, post.rev)) return;
      }
    },
  };
}
