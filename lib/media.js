// A photo or a video picked on the device: the service that publishes the post gives it the public address the networks download.
import { listAccounts } from "./accounts.js";
import { clientOf, connectedIds } from "./connections.js";
import { fail } from "./errors.js";
import { providerOf, serving } from "./providers/index.js";
import { savePreview } from "./thumbs.js";

async function mediaService(ctx, project, ids) {
  const connected = await connectedIds(ctx, project);
  const able = connected.filter((id) => providerOf(id).can.includes("media"));
  if (!able.length) throw fail("Connect a service that stores files to add them from this device.", 422, "not-connected");
  const chosen = project && Array.isArray(ids) ? (await listAccounts(ctx, project)).filter(({ id }) => ids.includes(id)).map((account) => serving(account, "publish", connected)) : [];
  return chosen.find((id) => able.includes(id)) || able[0];
}

// What the service calls the accounts the file is meant for.
const linksOf = async (ctx, project, ids, service) => (project && Array.isArray(ids) ? (await listAccounts(ctx, project)).filter(({ id }) => ids.includes(id)).map(({ links }) => links[service]).filter(Boolean) : []);

// `preview`: a small image made by the page, because a video has no thumbnail anywhere else.
export async function addMedia(ctx, { project, accounts, file: id, preview } = {}) {
  const service = await mediaService(ctx, project, accounts);
  const client = await clientOf(ctx, service);
  const file = await ctx.files.get(String(id || ""));
  if (!file) throw fail("This file is no longer available. Choose it again.", 404, "media");
  const url = await client.upload(file, { links: await linksOf(ctx, project, accounts, service) });
  const thumb = await savePreview(ctx, file.id, preview).catch(() => null);
  await ctx.files.delete(file.id).catch(() => {});
  return { media: { type: file.type === "image/gif" ? "gif" : file.type.startsWith("video/") ? "video" : "image", url, name: file.name, size: file.size, ...(thumb ? { thumb } : {}) } };
}
