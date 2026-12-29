// The host of Meta that receives videos, for Instagram and for Facebook: one request, streamed by Noyau, which this plugin never holds.
const UPLOADS = "https://rupload.facebook.com";
const TYPES = ["video/mp4", "video/quicktime"];

const problem = (message, code = "refused", more = {}) => Object.assign(new Error(message), { code, statusCode: code === "busy" ? 429 : 422, own: true, ...more });

// A copy of a file of the project, as it is now. `work(file)` uses it, then the copy is deleted.
export async function withProjectFile(ctx, { project, file: name, what }, work) {
  let file;
  try { file = await ctx.files.fromProject({ projectId: project, name }); } catch (error) {
    if (error.code === "not-found") throw problem(`The ${what} of this post is no longer in the project's files.`);
    if (error.code === "too-large") throw problem(`The ${what} of this post is too large.`);
    throw problem(`Noyau could not read the ${what} of this post.`, "busy", { explained: true });
  }
  try { return await work(file); } finally { await ctx.files.delete(file.id).catch(() => {}); }
}

// `place`: where this video goes on that host. `url`: a public address Meta reads itself, instead of a file of the project.
export async function sendVideo(ctx, { name, token, place, project, file, url, limits }) {
  const send = async (headers, more = {}) => {
    const response = await ctx.fetch(`${UPLOADS}${place}`, { method: "POST", headers: { authorization: `OAuth ${token}`, ...headers }, ...more }).catch(() => { throw problem(`The video could not be sent to ${name}.`, "busy", { explained: true }); });
    const reply = await response.json().catch(() => null);
    if (response.ok && reply?.success === true) return;
    if (response.status === 401) throw problem(`${name} refused the key when it received the video. Create a new one and replace it in Connections.`, "key");
    throw response.status >= 500 || response.status === 429 || reply?.debug_info?.retriable !== false ? problem(`${name} did not take the video.`, "busy", { explained: true }) : problem(`${name} refused this video. It needs ${limits}.`);
  };
  if (url) return send({ file_url: url });
  return withProjectFile(ctx, { project, file, what: "video" }, async ({ id, type, size }) => {
    if (!TYPES.includes(type)) throw problem(`${name} does not take the format of this video. It needs an MP4 or MOV file.`);
    await send({ offset: "0", file_size: String(size) }, { file: id });
  });
}
