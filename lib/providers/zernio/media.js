// Sends a photo or a video picked on the device to Zernio, which gives it the public address the networks download.
import { fail } from "../../errors.js";

// Zernio refuses a single request above 4.48 MB: larger files go to its storage first.
const DIRECT_MAX = 4_000_000;
const REASONS = {
  media_empty_or_corrupt: "Zernio cannot read this file. Choose another one.",
  payload_too_large: "This file is too large for Zernio.",
};

function refusal({ status, body }) {
  const code = body?.error?.code;
  if (REASONS[code]) return fail(REASONS[code], 422, "media");
  if (status === 401) return fail("Zernio refused the API key. Create a new one in Zernio and enter it again.", 422, "key");
  if (status === 402) return fail("Your Zernio plan or balance does not cover this file.", 422, "access");
  if (status === 403) return fail("This Zernio key cannot add files. Create a key with write access to posts.", 422, "access");
  if (status === 413) return fail("This file is too large for Zernio.", 422, "media");
  if (status === 429) return fail("Zernio is limiting requests. Try again in a minute.", 429, "busy");
  return fail("Zernio did not receive the file. Try again.", 502, "media");
}

async function sendLarge(ctx, client, file) {
  const start = await client.send("POST", "/media/uploads", { filename: file.name, contentType: file.type, size: file.size }, { "idempotency-key": file.id });
  if (start.status !== 201) throw refusal(start);
  const { id, uploadUrl } = start.body;
  let stored;
  try { stored = await ctx.fetch(uploadUrl, { method: "PUT", headers: { "content-type": file.type }, file: file.id }); }
  catch (error) {
    // Zernio does not document where it stores large files: another address needs a new version of this plugin.
    if (error.code === "network-denied") throw fail("Zernio stores large files at an address this plugin does not know. Add the file by link instead.", 422, "media");
    throw fail("The file could not be sent to Zernio. Try again.", 502, "media");
  }
  if (!stored.ok) throw refusal({ status: stored.status });
  const done = await client.send("POST", `/media/uploads/${encodeURIComponent(id)}/complete`);
  if (done.status !== 200) throw refusal(done);
  return done.body.url || start.body.url;
}

async function sendSmall(client, file) {
  const reply = await client.upload("/media/uploads", file.id, { "x-filename": encodeURIComponent(file.name), "content-type": "application/octet-stream", "idempotency-key": file.id });
  if (reply.status !== 201 && reply.status !== 200) throw refusal(reply);
  return reply.body.url;
}

export async function upload(ctx, client, file) {
  const url = await (file.size > DIRECT_MAX ? sendLarge(ctx, client, file) : sendSmall(client, file));
  if (!/^https:\/\//.test(url || "")) throw refusal({ status: 502 });
  return url;
}
