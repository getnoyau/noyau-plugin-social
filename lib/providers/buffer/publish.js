// Publishing through Buffer: one Buffer post for each account of a post, all sent in one request.
import { exclusive } from "../../queue.js";
import { NETWORKS } from "../../networks.js";
import { clean, problem, unsure } from "./api.js";
import { combine, FIELDS, idsOf, statusOf } from "./posts.js";

const SENT = "buffer.sent";
const SENT_MS = 60 * 86_400_000;
// The clocks of Buffer and of this server may differ a little.
const CLOCK_MS = 2 * 60_000;
// Any category works for YouTube; this one is "People & Blogs", its own default.
const YOUTUBE_CATEGORY = "22";
const ACTION = "{ __typename ... on PostActionSuccess { post { FIELDS } } ... on MutationError { message } }".replace("FIELDS", FIELDS);
const REMOVED = "{ __typename ... on DeletePostSuccess { id } ... on MutationError { message } }";
const label = (network) => NETWORKS[network].label;

const units = (text) => text.length;
const points = (text) => [...text].length;
// How Buffer counts each network. X is left to Buffer: its limit depends on the plan of the account.
const TEXT = {
  instagram: { most: () => 2200, count: (text) => units(text) + (text.match(/\n/g) || []).length },
  facebook: { most: () => 5000, count: units },
  linkedin: { most: () => 3000, count: (text) => units(text.replace(/https?:\/\/\S+/g, "x".repeat(24))) },
  threads: { most: () => 500, count: points },
  tiktok: { most: (video) => (video ? 2200 : 4000), count: units },
  youtube: { most: () => 5000, count: units },
};

const titleOf = ({ text, options = {} }) => (options.title || text.trim().split("\n")[0]).trim().slice(0, 100);

function* reasons({ network, channel }, post) {
  const kinds = post.media.map(({ type }) => type);
  const videos = kinds.filter((kind) => kind === "video").length;
  const documents = kinds.filter((kind) => kind === "document").length;
  if (!channel) { yield "This account is no longer connected to Buffer. Connect it there again, or edit it in Accounts."; return; }
  if (channel.lost) yield "Buffer has lost access to this account. Reconnect it in Buffer.";
  if (channel.locked) yield "Buffer has locked this account: your plan allows fewer channels.";
  if (channel.paused) yield "The queue of this account is paused in Buffer: the post would not go out. Resume it there first.";
  if (channel.reminder) yield network === "instagram" ? "Buffer cannot publish on a personal Instagram account, only send a reminder to your phone. Switch it to a professional account." : "Buffer cannot publish in a Facebook group, only send a reminder to your phone.";
  const limit = TEXT[network];
  const most = limit?.most(videos > 0);
  if (limit && limit.count(post.text) > most) yield `The text is too long: ${limit.count(post.text)} characters, ${most} at most.`;
  if (documents && (network !== "linkedin" || kinds.length > 1)) yield network === "linkedin" ? "A document must be the only file of the post." : "Documents cannot be published here.";
  if (network === "instagram" && kinds.length === documents) yield "Instagram needs a photo or a video.";
  if (network === "tiktok") {
    if (kinds.length === documents) yield "TikTok needs photos or a video.";
    if (videos && kinds.length > 1) yield "TikTok takes one video, or only photos.";
    if (post.options?.tiktok !== "public") yield "Buffer publishes on TikTok directly and for everyone: it has no inbox and no private posts. Choose “Publish for everyone” and confirm.";
  }
  if (network === "youtube") {
    if (videos !== 1 || kinds.length > 1) yield "YouTube needs one video and nothing else.";
    if (!titleOf(post)) yield "YouTube needs a title.";
    if (/[<>]/.test(`${post.text}${post.options?.title || ""}`)) yield "YouTube does not accept < or > in the title and the text.";
  }
}

const details = {
  instagram: ({ media }) => ({ type: media.length === 1 && media[0].type === "video" ? "reel" : "post", shouldShareToFeed: true }),
  facebook: () => ({ type: "post" }),
  youtube: (post) => ({ title: titleOf(post), categoryId: YOUTUBE_CATEGORY, privacy: post.options?.visibility || "public", type: "regularVideo" }),
};

export function publisher(ctx, ask, channels, posts, files) {
  const readChannels = async (options) => { const { all, organizations } = await channels.read(options); return { byId: new Map(all.map((item) => [item.id, item])), queue: new Map(organizations.map(({ id, queue }) => [id, queue])) }; };
  const combined = (nodes, { byId }) => combine(nodes, (id) => byId.get(id)?.network);
  const known = (nodes) => new Map(nodes.map((node) => [node.id, node]));

  const inputOf = (post, { network }, organization, idOf) => ({
    text: post.text, schedulingType: "automatic", mode: "customScheduled", dueAt: new Date(post.at).toISOString(),
    assets: post.media.map(({ type, url, name }) => { const id = idOf(url, organization); return type === "video" ? { video: { id } } : type === "document" ? { document: { id, title: name || "Document" } } : { image: { id } }; }),
    ...(details[network] ? { metadata: { [network]: details[network](post) } } : {}),
  });

  // Runs several changes in one request. Gives the answer of each one; `null` when Buffer does not know the post.
  async function run(steps) {
    const { data, missing } = await ask(`mutation(${steps.map(({ kind }, index) => `$i${index}: ${kind}Input!`).join(", ")}) { ${steps.map(({ kind }, index) => `m${index}: ${kind[0].toLowerCase()}${kind.slice(1)}(input: $i${index}) ${kind === "DeletePost" ? REMOVED : ACTION}`).join(" ")} }`,
      Object.fromEntries(steps.map(({ input }, index) => [`i${index}`, input])), { needs: "posts:write", write: true });
    const replies = steps.map((_, index) => data[`m${index}`] || null);
    // An answer that is neither there nor said to be missing: nobody knows what happened.
    if (replies.some((reply, index) => !reply && !missing.includes(`m${index}`))) throw unsure();
    return replies;
  }

  async function remove(ids) {
    if (!ids.length) return;
    let left = ids;
    // A post already gone empties the whole answer: the others are asked again.
    while (left.length) {
      const asked = left;
      const { data, missing } = await ask(`mutation(${asked.map((_, index) => `$i${index}: DeletePostInput!`).join(", ")}) { ${asked.map((_, index) => `m${index}: deletePost(input: $i${index}) ${REMOVED}`).join(" ")} }`, Object.fromEntries(asked.map((id, index) => [`i${index}`, { id }])), { needs: "posts:write", write: true });
      if (asked.some((_, index) => data[`m${index}`] && data[`m${index}`].__typename !== "DeletePostSuccess")) throw problem("Buffer refused to delete this post. Delete it in Buffer.", "refused");
      left = asked.filter((_, index) => !data[`m${index}`] && !missing.includes(`m${index}`));
      if (left.length === asked.length) throw unsure();
    }
    await posts.changed(new Map(ids.map((id) => [id, null])));
  }

  // Why Buffer refused, for each network. Its own sentence is about the post, so it is shown like the checks of any network.
  function refusal(targets, replies, { byId, queue }) {
    const issues = targets.flatMap(({ network, link }, index) => {
      const reply = replies[index];
      if (reply?.post) return [];
      const most = queue.get(byId.get(link)?.organization);
      const message = reply?.__typename === "LimitReachedError"
        ? `The queue of this account is full in Buffer${most ? `: ${most} scheduled posts at most on your plan` : ""}. Wait until one is published, or cancel one.`
        : clean(reply?.message) || "Buffer refused this post.";
      return [{ network, message }];
    });
    return problem(`Buffer refused this post: ${issues.map(({ network, message }) => `${label(network)}: ${message}`).join(" ")}`, "refused", 422, { issues });
  }

  const note = (ownId, change) => exclusive(SENT, async () => {
    const saved = (await ctx.storage.get(SENT)) || {};
    await ctx.storage.set(SENT, Object.fromEntries(Object.entries({ ...saved, [ownId]: { ...saved[ownId], ...change } }).filter(([, { at }]) => Date.now() - at < SENT_MS)));
  });

  async function prepare(post, targets) {
    const state = await readChannels();
    const places = targets.map((target) => ({ ...target, channel: state.byId.get(target.link) }));
    const lost = places.find(({ channel }) => !channel);
    if (lost) throw problem(`@${lost.handle} (${label(lost.network)}) is no longer connected to Buffer. Connect it there again, or edit it in Accounts.`, "account");
    const idOf = post.media.length ? await files.attach(post.media, [...new Set(places.map(({ channel }) => channel.organization))]) : null;
    return { state, inputs: new Map(places.map((target) => [target.link, inputOf(post, target, target.channel.organization, idOf)])) };
  }

  const open = (nodes) => { if (nodes.some((node) => ["published", "publishing"].includes(statusOf(node)))) throw problem("This post is already published or being published.", "published", 409); };

  return {
    parts: idsOf,
    // No request: Buffer itself checks the post when it arrives, and refuses it whole. Only the state of a channel may be read again.
    async check(post) {
      const issues = (state) => post.targets.flatMap(({ network, link }) => [...reasons({ network, channel: state.byId.get(link) }, post)].map((message) => ({ network, message })));
      const found = issues(await readChannels());
      const held = ({ byId }) => post.targets.some(({ link }) => { const channel = byId.get(link); return !channel || channel.lost || channel.locked || channel.paused || channel.reminder; });
      // Repaired in Buffer since the last reading.
      return found.length && held(await readChannels()) ? issues(await readChannels({ after: Date.now() })) : found;
    },

    async schedule(post) {
      const { state, inputs } = await prepare(post, post.targets);
      // Buffer keeps no id of ours: what is sent is noted first, to recognise it if the answer is lost.
      await note(post.id, { at: Date.now(), dueAt: post.at, text: post.text, links: post.targets.map(({ link }) => link), ids: null });
      const replies = await run(post.targets.map(({ link }) => ({ kind: "CreatePost", input: { channelId: link, ...inputs.get(link) } })));
      const made = replies.flatMap((reply) => (reply?.post ? [reply.post] : []));
      if (made.length < replies.length) {
        // All or nothing: a post that only went to some networks would be sent twice to them at the next try.
        await remove(made.map(({ id }) => id)).catch(() => { throw unsure(); });
        throw refusal(post.targets, replies, state);
      }
      await note(post.id, { ids: made.map(({ id }) => id) });
      await posts.changed(known(made));
      await files.used(made, (id) => state.byId.get(id)?.organization);
      return combined(made, state);
    },

    async change(post) {
      const before = [...(await posts.byId(idsOf(post.remoteId), { force: true })).values()].filter(Boolean);
      if (!before.length) throw problem("Buffer no longer has this post. Open the calendar again to see its state.", "gone", 404);
      open(before);
      const { state, inputs } = await prepare(post, post.targets);
      const nodeOf = (link) => before.find(({ channelId }) => channelId === link);
      const added = post.targets.filter(({ link }) => !nodeOf(link));
      const edited = post.targets.filter(({ link }) => nodeOf(link));
      const removed = before.filter(({ channelId }) => !post.targets.some(({ link }) => link === channelId));
      const replies = await run([
        ...added.map(({ link }) => ({ kind: "CreatePost", input: { channelId: link, ...inputs.get(link) } })),
        ...edited.map(({ link }) => ({ kind: "EditPost", input: { id: nodeOf(link).id, ...inputs.get(link) } })),
      ]);
      const made = replies.slice(0, added.length).flatMap((reply) => (reply?.post ? [reply.post] : []));
      const kept = replies.slice(added.length).flatMap((reply) => (reply?.post ? [reply.post] : []));
      if (made.length + kept.length < replies.length) {
        await remove(made.map(({ id }) => id)).catch(() => { throw unsure(); });
        await posts.changed(known(kept));
        const error = refusal([...added, ...edited], replies, state);
        if (kept.length) error.issues.unshift({ network: null, message: `The change was already made on ${new Intl.ListFormat("en").format(kept.map(({ channelId }) => label(state.byId.get(channelId).network)))}. Correct the post and save it again.` });
        throw error;
      }
      await remove(removed.map(({ id }) => id));
      const nodes = post.targets.map(({ link }) => [...made, ...kept].find(({ channelId }) => channelId === link));
      await posts.changed(known(nodes));
      await files.used(nodes, (id) => state.byId.get(id)?.organization);
      return combined(nodes, state);
    },

    async cancel(remoteId) {
      const nodes = [...(await posts.byId(idsOf(remoteId), { force: true })).values()].filter(Boolean);
      open(nodes);
      await remove(nodes.map(({ id }) => id));
    },

    // The post whose answer was lost, or null. Buffer may hold only a part of it: that part is deleted, so the whole can be sent again.
    async find(ownId) {
      const sent = (await ctx.storage.get(SENT))?.[ownId];
      if (!sent) return null;
      const state = await readChannels();
      let nodes;
      if (sent.ids) nodes = [...(await posts.byId(sent.ids)).values()].filter(Boolean);
      else {
        const groups = groupsOf(sent.links, state.byId);
        const recent = await posts.pages(groups, { sort: "createdAt", where: { createdAt: { start: new Date(sent.at - CLOCK_MS).toISOString() } } });
        nodes = sent.links.flatMap((link) => {
          const near = recent.filter((node) => node.channelId === link && Date.parse(node.dueAt) === Date.parse(sent.dueAt));
          const same = near.find(({ text }) => clean(text) === clean(sent.text)) || (near.length === 1 ? near[0] : null);
          return same ? [same] : [];
        });
      }
      if (!nodes.length) return null;
      if (nodes.length < sent.links.length && nodes.every((node) => statusOf(node) === "scheduled")) { await remove(nodes.map(({ id }) => id)); return null; }
      await note(ownId, { ids: nodes.map(({ id }) => id) });
      await posts.changed(known(nodes));
      return combined(nodes, state);
    },

    // Several posts in one request, by their remoteId: what the rest of the plugin asks when the time of a post has come.
    async several(remoteIds) {
      const state = await readChannels();
      const nodes = await posts.byId([...new Set(remoteIds.flatMap(idsOf))]);
      const replies = new Map(remoteIds.map((remoteId) => [remoteId, combined(idsOf(remoteId).map((id) => nodes.get(id)).filter(Boolean), state)]));
      await files.used([...nodes.values()].filter(Boolean), (id) => state.byId.get(id)?.organization);
      return replies;
    },
    async one(remoteId) { return (await this.several([remoteId])).get(remoteId); },

    // `own`: the remoteIds this plugin holds, to give back as one the posts it made for several accounts.
    async list(links, from, to, { own = [] } = {}) {
      const state = await readChannels();
      const groups = groupsOf(links, state.byId);
      if (!groups.length) return [];
      const answer = (nodes) => {
        const byId = known(nodes);
        const mine = own.map(idsOf);
        const held = new Set(mine.flat());
        return [...mine.filter((ids) => ids.every((id) => byId.has(id))).map((ids) => ids.map((id) => byId.get(id))), ...nodes.filter(({ id }) => !held.has(id)).map((node) => [node])].map((group) => combined(group, state));
      };
      try { return answer(await posts.between(groups, from, to)); }
      catch (failure) { if (failure.known) failure.known = answer(failure.known); throw failure; }
    },
  };
}

export function groupsOf(links, byId) {
  const groups = new Map();
  for (const link of links) { const channel = byId.get(link); if (channel) groups.set(channel.organization, [...(groups.get(channel.organization) || []), link]); }
  return [...groups];
}
