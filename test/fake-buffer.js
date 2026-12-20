// A small Buffer, as its documentation describes it: three channels, posts that stay in memory, uploads and its limits. Nothing is published. Used by the unit and browser tests.
import { execute } from "./fake-graphql.js";

export const BUFFER_KEY = "buffer-test-key-not-real";
export const ORGANIZATION = "65a0000000000000000000aa";
export const CHANNELS = [
  { id: "65b000000000000000000001", service: "instagram", type: "business", name: "atlas.app", externalLink: "https://www.instagram.com/atlas.app" },
  { id: "65b000000000000000000002", service: "twitter", type: "profile", name: "atlas_hq", externalLink: "https://x.com/atlas_hq" },
  { id: "65b000000000000000000003", service: "linkedin", type: "page", name: "Atlas", externalLink: "https://www.linkedin.com/company/atlas" },
];
export const SCOPES = ["account:read", "posts:read", "posts:write", "assets:read", "assets:write", "insightsRead"];
const DAY = 86_400_000;
const SECRET = "private words of Buffer";

const refuse = (code, message = SECRET) => Object.assign(new Error(message), { code });
const channelOf = (item) => ({ displayName: item.name, isDisconnected: false, isLocked: false, isQueuePaused: false, ...item });
const id = (state, prefix) => `${prefix}${String(state.count = (state.count || 0) + 1).padStart(22, "0")}`;
const invalid = (message) => ({ __typename: "InvalidInputError", __implements: "MutationError", message });

export function bufferState(more = {}) {
  return { requests: [], posts: [], assets: new Map(), scopes: SCOPES, queue: 10, channels: CHANNELS, uploads: [], ...more };
}

const nodeOf = (post) => ({ schedulingType: "automatic", notificationStatus: null, externalLink: null, sentAt: null, error: null, metrics: null, metricsUpdatedAt: null, ...post });

function assetsOf(state, inputs = []) {
  return inputs.map((input) => {
    const [kind] = Object.keys(input);
    const asset = state.assets.get(input[kind].id);
    if (!asset) throw new Error(`Asset ${input[kind].id} not found.`);
    if (asset.status !== "ready") throw new Error(`Asset ${asset.id} is still processing. Read it with the assets query until it is ready.`);
    if (asset.type !== kind) throw new Error(`Asset ${asset.id} is a ${asset.type}, not a ${kind}.`);
    return { id: asset.id, source: asset.source, mimeType: asset.mimeType, type: asset.type };
  });
}

// What Buffer checks when a post arrives.
function issueOf(channel, { text = "", assets, metadata, schedulingType, mode, dueAt }) {
  const given = metadata?.[channel.service];
  if (schedulingType !== "automatic" || mode !== "customScheduled" || !(Date.parse(dueAt) > Date.now())) return "Choose a time in the future.";
  if (channel.service === "instagram" && !(assets.length && given?.type && "shouldShareToFeed" in given)) return "Instagram posts require at least one image or video.";
  if (channel.service === "facebook" && !given?.type) return "Facebook posts require a type.";
  if (channel.service === "youtube" && !(assets.length === 1 && given?.title && given?.categoryId)) return "YouTube posts require a video, a title and a category.";
  if (channel.service === "twitter" && text.length > 280) return `Post ${"65c000000000000000000009"} is too long for Twitter: ${text.length} of 280 characters.`;
  return text || assets.length ? null : "Text is required.";
}

function roots(state) {
  const need = (scope) => { if (!state.scopes.includes(scope)) throw refuse("FORBIDDEN", `This key needs the ${scope} scope.`); };
  const find = (key) => { const post = state.posts.find((item) => item.id === key); if (!post) throw refuse("NOT_FOUND"); return post; };
  const save = (channel, input, before) => {
    let assets;
    try { assets = assetsOf(state, input.assets); } catch (failure) { return invalid(failure.message); }
    const message = state.refuse?.(channel, input) || issueOf(channel, { ...input, assets });
    if (message) return invalid(message);
    if (!before && state.posts.filter(({ channelId, status }) => channelId === channel.id && status === "scheduled").length >= state.queue) return { __typename: "LimitReachedError", __implements: "MutationError", message: SECRET };
    const post = Object.assign(before || { id: id(state, "c0"), createdAt: new Date().toISOString(), channelId: channel.id, status: "scheduled" }, { text: input.text, dueAt: input.dueAt, assets, metadata: input.metadata });
    if (!before) state.posts.push(post);
    return { __typename: "PostActionSuccess", post: nodeOf(post) };
  };
  return {
    query: {
      account: { run: () => { need("account:read"); return { organizations: [{ id: ORGANIZATION, name: "Atlas", limits: { scheduledPosts: state.queue } }] }; } },
      channels: { args: { input: "ChannelsInput" }, run: ({ input }) => { need("account:read"); if (input.organizationId !== ORGANIZATION) throw refuse("NOT_FOUND"); return state.channels.map(channelOf); } },
      post: { args: { input: "PostInput" }, run: ({ input }) => { need("posts:read"); return nodeOf(find(input.id)); } },
      posts: {
        args: { input: "PostsInput", first: "Int", after: "String" },
        run({ input: { filter = {}, sort = [] }, first = 10, after }) {
          need("posts:read");
          const inside = (value, { start, end } = {}) => Boolean(value) && (!start || value >= start) && (!end || value <= end);
          const rows = state.posts.filter((post) => (!filter.channelIds || filter.channelIds.includes(post.channelId)) && (!filter.status || filter.status.includes(post.status))
            && (!filter.dueAt || inside(post.dueAt, filter.dueAt)) && (!filter.createdAt || inside(post.createdAt, filter.createdAt)) && (!filter.startDate || post.createdAt > filter.startDate || post.dueAt > filter.startDate))
            .sort((a, b) => (sort[0]?.direction === "desc" ? -1 : 1) * a[sort[0].field].localeCompare(b[sort[0].field]));
          const start = Number(after || 0);
          const size = Math.min(first, 100);
          return { edges: rows.slice(start, start + size).map((post) => ({ node: nodeOf(post) })), pageInfo: { hasNextPage: start + size < rows.length, endCursor: String(start + size) } };
        },
      },
      assets: { args: { input: "AssetsInput" }, run: ({ input }) => { need("assets:read"); return { edges: input.ids.filter((key) => state.assets.has(key)).map((key) => ({ node: state.assets.get(key) })) }; } },
    },
    mutation: {
      createPost: { args: { input: "CreatePostInput" }, run({ input }) { need("posts:write"); const channel = state.channels.find((item) => item.id === input.channelId); return channel ? save(channelOf(channel), input) : invalid("Channel not found."); } },
      editPost: { args: { input: "EditPostInput" }, run({ input }) { need("posts:write"); const post = find(input.id); return save(channelOf(state.channels.find((item) => item.id === post.channelId)), input, post); } },
      deletePost: { args: { input: "DeletePostInput" }, run({ input }) { need("posts:write"); state.posts.splice(state.posts.indexOf(find(input.id)), 1); return { __typename: "DeletePostSuccess", id: input.id }; } },
    },
  };
}

const reply = (status, body, headers = {}) => ({ status, body, headers });
const metadataOf = (header = "") => Object.fromEntries(header.split(",").map((pair) => pair.trim().split(" ")).map(([name, value]) => [name, Buffer.from(value || "", "base64").toString("utf8")]));
const TYPES = { jpg: ["image", "image/jpeg"], jpeg: ["image", "image/jpeg"], png: ["image", "image/png"], webp: ["image", "image/webp"], gif: ["image", "image/gif"], mp4: ["video", "video/mp4"], mov: ["video", "video/quicktime"], pdf: ["document", "application/pdf"] };

function upload(url, headers, state, body) {
  if (!state.scopes.includes("assets:write")) return reply(403, "Forbidden", state.headers ? { "www-authenticate": 'Bearer error="insufficient_scope", scope="assets:write"' } : {});
  if (state.uploadStatus) return reply(state.uploadStatus, SECRET);
  const link = url.pathname === "/uploads/url";
  const given = link ? JSON.parse(body) : null;
  const { filename, organizationId } = link ? { filename: given.metadata.name, organizationId: given.metadata.organizationId } : metadataOf(headers["upload-metadata"]);
  const size = link ? null : Number(headers["upload-length"]);
  if (organizationId !== ORGANIZATION || (!link && (headers["tus-resumable"] !== "1.0.0" || headers["content-type"] !== "application/offset+octet-stream" || body.length !== size))) return reply(400, SECRET);
  if (size > 100 * 1024 * 1024) return reply(413, SECRET);
  const [type, mimeType] = TYPES[filename.split(".").at(-1).toLowerCase()] || [];
  if (!type) return reply(415, SECRET);
  const asset = { id: id(state, "a0"), type, mimeType, status: link && state.slow ? "processing" : "ready", source: `${state.media || "https://media.buffer.example"}/${state.assets.size + 1}_${filename}`, thumbnail: "" };
  state.assets.set(asset.id, asset);
  state.uploads.push({ link, filename, size, url: given?.url });
  return asset.status === "ready" ? reply(link ? 200 : 201, asset) : reply(202, { id: asset.id, status: "processing" });
}

// Answers { status, body, headers }. `state.headers`: whether the limits come in headers, as Noyau may or may not pass them on.
export function answerBuffer(url, headers, state, body = "") {
  if (headers.authorization !== `Bearer ${state.key || BUFFER_KEY}`) return url.hostname === "uploads.buffer.com" ? reply(401, SECRET) : reply(200, { data: null, errors: [{ message: SECRET, extensions: { code: "UNAUTHORIZED" } }] });
  if (url.pathname.startsWith("/uploads")) return upload(url, headers, state, body);
  state.requests.push({ at: Date.now(), query: JSON.parse(body).query });
  if (state.status) return reply(state.status, { errors: [] });
  if (state.limit) return reply(429, { errors: [{ message: SECRET, extensions: { code: "RATE_LIMIT_EXCEEDED", window: state.limit } }] }, state.headers ? { "retry-after": "753" } : {});
  const result = execute(JSON.parse(body), roots(state));
  // The post exists, and its answer is lost on the way. Or the request itself never arrived.
  if (state.drop && /^mutation/.test(JSON.parse(body).query)) { state.drop = false; return reply(502, {}); }
  const left = state.left ?? 900;
  return reply(200, result, state.headers ? { ratelimit: `"15m"; r=140; t=800, "24h"; r=500; t=80000, "30d"; r=${left}; t=600000`, "ratelimit-policy": '"15m"; q=150; w=900, "24h"; q=600; w=86400, "30d"; q=3000; w=2592000' } : {});
}

export const isBuffer = (url) => ["api.buffer.com", "uploads.buffer.com"].includes(new URL(url).hostname);

// For `testPlugin`. A device file arrives as its size: the fake only counts the bytes.
export const fetchBuffer = async (address, init, state, files = []) => {
  const body = init.file ? { length: files.find(({ id: key }) => key === init.file).size } : init.body;
  const { status, body: answered, headers } = answerBuffer(new URL(address), init.headers, state, body);
  return new Response(typeof answered === "string" ? answered : JSON.stringify(answered), { status, headers });
};

// Sends every post whose time has come, as Buffer does.
export function publishDue(state, now = Date.now()) {
  for (const post of state.posts.filter(({ status, dueAt }) => status === "scheduled" && Date.parse(dueAt) <= now)) Object.assign(post, { status: "sent", sentAt: post.dueAt, externalLink: `https://social.example/${post.id}` });
}

// Posts sent on the last days with their figures. `reach` is a 0 the network did not report.
export function sentPosts(now = Date.now(), channel = CHANNELS[0].id, grown = 0) {
  return [2, 4, 6, 8, 10, 12].map((days, index) => ({
    id: `d0000000000000000000000${index}`, channelId: channel, status: "sent", text: `Post ${index + 1} #atlas`, dueAt: new Date(now - days * DAY).toISOString(), sentAt: new Date(now - days * DAY).toISOString(), createdAt: new Date(now - (days + 1) * DAY).toISOString(),
    externalLink: `https://www.instagram.com/p/b${index}/`, assets: [{ id: `a1000000000000000000000${index}`, source: `https://media.buffer.example/s${index}.jpg`, mimeType: "image/jpeg", type: "image" }],
    metrics: [["reactions", 40 + index + grown], ["comments", 5], ["shares", 0], ["saves", 3], ["views", 1000 + grown * 10], ["reach", 0], ["follows", 1]].map(([type, value]) => ({ type, value, unit: "count" })), metricsUpdatedAt: new Date(now - 3_600_000).toISOString(),
  }));
}
