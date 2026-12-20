// Files of a post. Buffer attaches its own copy by id; the rest of the plugin only knows the address of each file, so the ids are kept here.
import { exclusive } from "../../queue.js";
import { missingScope, problem, refusedKey, scopeOf, https } from "./api.js";

const UPLOAD_URL = "https://uploads.buffer.com";
const KEY = "buffer.files";
const DAY = 86_400_000;
// Buffer deletes after seven days a file that no post uses.
const UNUSED_MS = 6.5 * DAY;
const KEPT_MS = 400 * DAY;
const FILES_MAX = 3000;
const GIF_MAX = 15 * 1024 * 1024;
// One request takes 100 MB. Larger files need several, which Noyau cannot send yet.
const FILE_MAX = 100_000_000;
const WAIT_SECONDS = 4;
const EXTENSION = { image: "jpg", gif: "gif", video: "mp4", document: "pdf" };

const base64 = (text) => Buffer.from(String(text)).toString("base64");
// The address as the browser writes it: the calendar stores it that way, and Buffer may not.
const nameOf = (organization, url) => `${organization} ${new URL(url).href}`;
const media = (message) => problem(message, "media");

async function failure(response) {
  if (response.status === 401) return refusedKey();
  if (response.status === 403) return missingScope(scopeOf(response, await response.text().catch(() => ""), "assets:write"));
  if (response.status === 413) return media("This file is too large for Buffer.");
  if (response.status === 415) return media("Buffer does not accept this type of file.");
  if (response.status === 422) return media("Buffer could not read this file. Choose another one, or add it from your device if it was a link.");
  if (response.status === 429) return problem("Too many files were sent to Buffer. Try again in a few minutes.", "busy", 429);
  return problem("Buffer did not receive the file. Try again.", "media", 502);
}

export function filesOf(ctx, key, ask) {
  const headers = { authorization: `Bearer ${key}`, accept: "application/json" };
  const keep = (entries) => exclusive(KEY, async () => {
    const now = Date.now();
    const files = { ...await ctx.storage.get(KEY), ...entries };
    await ctx.storage.set(KEY, Object.fromEntries(Object.entries(files).filter(([, item]) => item && now - item.at < KEPT_MS).sort(([, a], [, b]) => b.at - a.at).slice(0, FILES_MAX)));
  });

  async function send(path, init) {
    let response;
    try { response = await ctx.fetch(`${UPLOAD_URL}${path}`, { method: "POST", ...init, headers: { ...headers, ...init.headers } }); }
    catch { throw problem("The file could not be sent to Buffer. Try again.", "media", 502); }
    if (![200, 201, 202].includes(response.status)) throw await failure(response);
    const body = await response.json().catch(() => null);
    if (!body?.id) throw problem("Buffer did not receive the file. Try again.", "media", 502);
    return body;
  }

  async function copy({ url, type }, organization) {
    const last = new URL(url).pathname.split("/").at(-1);
    const name = /\.[a-z0-9]{3,4}$/i.test(last) ? last : `file.${EXTENSION[type]}`;
    const asset = await send("/uploads/url", { headers: { "content-type": "application/json", prefer: `wait=${WAIT_SECONDS}` }, body: JSON.stringify({ url, metadata: { name, organizationId: organization } }) });
    return { id: asset.id, at: Date.now(), link: true, waiting: asset.status !== "ready" };
  }

  return {
    // A file picked on the device, sent in one request: Noyau streams it, the plugin never holds it.
    async upload(file, organization) {
      if (file.size > FILE_MAX) throw media("This file is larger than 100 MB, the most Buffer takes from here. Choose a smaller one.");
      if (file.type === "image/gif" && file.size > GIF_MAX) throw media("This GIF is larger than 15 MB, the most Buffer takes. Choose a smaller one.");
      const asset = await send("/uploads", {
        file: file.id,
        headers: { "tus-resumable": "1.0.0", "content-type": "application/offset+octet-stream", "upload-length": String(file.size), "upload-metadata": `filename ${base64(file.name)},organizationId ${base64(organization)}` },
      });
      if (!https(asset.source)) throw problem("Buffer did not receive the file. Try again.", "media", 502);
      await keep({ [nameOf(organization, asset.source)]: { id: asset.id, at: Date.now() } });
      return asset.source;
    },
    // The id of each file in each organization, as a function. A file Buffer does not hold yet is copied there from its address.
    async attach(items, organizations) {
      const saved = (await ctx.storage.get(KEY)) || {};
      const now = Date.now();
      const found = {};
      const wanted = organizations.flatMap((organization) => items.map((item) => ({ item, organization, name: nameOf(organization, item.url) })));
      await Promise.all([...new Map(wanted.map((entry) => [entry.name, entry])).values()].map(async ({ item, organization, name }) => {
        const known = saved[name];
        const expired = known && !known.used && now - known.at > UNUSED_MS;
        if (expired && !known.link) throw media(`Buffer deletes the files that wait more than 7 days without a date. Add ${item.name || "the file"} again.`);
        found[name] = known && !expired ? known : await copy(item, organization);
        if (found[name] !== known) await keep({ [name]: found[name] });
      }));
      const waiting = Object.entries(found).filter(([, { waiting: late }]) => late);
      const late = waiting.filter(([name, item]) => saved[name] === item);
      if (late.length) {
        const ids = organizations.map((organization) => [organization, late.filter(([name]) => name.startsWith(`${organization} `)).map(([, { id }]) => id)]).filter(([, list]) => list.length);
        const { data } = await ask(`query(${ids.map((_, index) => `$i${index}: AssetsInput!`).join(", ")}) { ${ids.map((_, index) => `a${index}: assets(input: $i${index}) { edges { node { id status } } }`).join(" ")} }`,
          Object.fromEntries(ids.map(([organizationId, list], index) => [`i${index}`, { organizationId, ids: list }])), { needs: "assets:read", urgent: true });
        const states = new Map(Object.values(data).flatMap((page) => page?.edges || []).map(({ node }) => [node.id, node.status]));
        for (const [name, item] of late) {
          const state = states.get(item.id) || "failed";
          if (state === "failed") { await keep({ [name]: null }); throw media("Buffer could not read one of the files. Add it again."); }
          if (state === "ready") await keep({ [name]: found[name] = { ...item, waiting: false } });
        }
      }
      if (Object.values(found).some((item) => item.waiting)) throw problem("Buffer is still receiving a file of this post. Try again in a minute.", "busy", 409);
      return (url, organization) => found[nameOf(organization, url)].id;
    },
    // Files of posts Buffer holds: they stay there, so they can be attached again.
    async used(posts, organizationOf) {
      const entries = posts.flatMap(({ channelId, assets = [] }) => assets.filter(({ id, source }) => id && https(source)).map(({ id, source }) => [nameOf(organizationOf(channelId), source), { id, at: Date.now(), used: true }]));
      const saved = entries.length ? (await ctx.storage.get(KEY)) || {} : {};
      if (entries.some(([name, { id }]) => saved[name]?.id !== id || !saved[name].used)) await keep(Object.fromEntries(entries));
    },
  };
}
