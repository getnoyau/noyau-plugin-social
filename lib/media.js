// A photo or a video picked on the device or in the project's shared files: the service that publishes the post gives it the public address the networks download.
import { createHash } from "node:crypto";
import { listAccounts, projectKey } from "./accounts.js";
import { clientOf } from "./connections.js";
import { fail } from "./errors.js";
import { nameOf } from "./providers/index.js";
import { publishing, storageFor, throughProject } from "./publishing.js";
import { savePreview } from "./thumbs.js";

const PAGE = 24;
const GONE = "This file is no longer in the project's files. Remove it or choose another one.";
const TOO_LARGE = "This file is too large: images up to 20 MB, videos up to 100 MB.";
const shortName = (name) => name.split("/").at(-1);

async function copyOf(ctx, project, name) {
  projectKey(project);
  try { return await ctx.files.fromProject({ projectId: project, name: String(name) }); }
  catch (error) {
    if (error.code === "not-found") throw fail(GONE, 404, "media");
    if (error.code === "too-large") throw fail(TOO_LARGE, 422, "media");
    throw error;
  }
}

async function mediaService(ctx, project, ids) {
  const publishers = await publishing(ctx, project);
  const chosen = project && Array.isArray(ids) ? (await listAccounts(ctx, project)).filter(({ id }) => ids.includes(id)).map((account) => publishers.serving(account)[0]) : [];
  const wanted = chosen.filter(Boolean);
  const direct = wanted.find((id) => !storageFor(publishers, id));
  if (direct) throw fail(throughProject(nameOf(direct)), 422, "media");
  const stores = wanted.map((id) => storageFor(publishers, id));
  const service = stores.find((id) => wanted.includes(id)) || stores[0] || storageFor(publishers, null);
  if (!service) throw fail("Connect a service that stores files to publish photos and videos.", 422, "not-connected");
  return service;
}

// What the service calls the accounts the file is meant for.
const linksOf = async (ctx, project, ids, service) => (project && Array.isArray(ids) ? (await listAccounts(ctx, project)).filter(({ id }) => ids.includes(id)).map(({ links }) => links[service]).filter(Boolean) : []);

const kindOf = (type) => (type === "image/gif" ? "gif" : type.startsWith("video/") ? "video" : "image");

// The images and videos of the project's shared files, newest first.
export async function projectFiles(ctx, { project, search, offset } = {}) {
  projectKey(project);
  const { files, next } = await ctx.noyau.projects.files({ projectId: project, search, offset, limit: PAGE });
  return { files, next };
}

export async function projectFileThumb(ctx, { project, name } = {}) {
  projectKey(project);
  return { data: (await ctx.noyau.projects.fileThumbnail({ projectId: project, name })).data };
}

async function listed(ctx, project, name) {
  for (let offset = 0; offset !== null;) {
    const page = await ctx.noyau.projects.files({ projectId: project, search: name.slice(0, 100), offset, limit: 100 });
    const file = page.files.find((item) => item.name === name);
    if (file) return file;
    offset = page.next;
  }
  return null;
}

// A shared file named by a post: nothing is sent anywhere until the post is scheduled.
export async function addProjectFile(ctx, { project, name, preview } = {}) {
  projectKey(project);
  const file = await listed(ctx, project, String(name || ""));
  if (!file) throw fail(GONE, 404, "media");
  if (file.tooLarge) throw fail(TOO_LARGE, 422, "media");
  const id = `p${createHash("sha256").update(JSON.stringify([project, file.name, file.updatedAt])).digest("hex").slice(0, 32)}`;
  const thumb = await savePreview(ctx, id, preview).catch(() => null);
  return { media: { type: kindOf(file.type), file: file.name, name: shortName(file.name), size: file.size, ...(thumb ? { thumb } : {}) } };
}

// `projectFile`: the name of a shared file, instead of the id of a picked one. `preview`: a small image made by the page, because a video has no thumbnail anywhere else.
export async function addMedia(ctx, { project, accounts, file: id, projectFile, preview } = {}) {
  const service = await mediaService(ctx, project, accounts);
  const client = await clientOf(ctx, service);
  const file = projectFile ? await copyOf(ctx, project, projectFile) : await ctx.files.get(String(id || ""));
  if (!file) throw fail("This file is no longer available. Choose it again.", 404, "media");
  let url;
  try { url = await client.upload(file, { links: await linksOf(ctx, project, accounts, service) }); }
  // A picked file can be sent again; a copy of a shared one is made again.
  catch (error) { if (projectFile) await ctx.files.delete(file.id).catch(() => {}); throw error; }
  const thumb = await savePreview(ctx, file.id, preview).catch(() => null);
  await ctx.files.delete(file.id).catch(() => {});
  return { media: { type: kindOf(file.type), url, name: shortName(file.name), size: file.size, ...(thumb ? { thumb } : {}) } };
}
