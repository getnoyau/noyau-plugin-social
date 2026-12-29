// Who publishes for a project: the connected services that can, less the keys that only read.
import { clientOf, connectedIds, rightsOf } from "./connections.js";
import { isHeldHere, providerOf, serviceOf, servingAll } from "./providers/index.js";

const LEARN_MS = 4000;

// { connected, ids, serving(account), readOnly(account) }. `ids`: the connections that publish. `serving`: those that publish for this account, the first one chosen.
// `readOnly`: the connection linked to this account whose key can only read its figures, or null.
// A service that plans posts itself comes before one whose posts Social must send: they go out at their time even when this computer is off.
export async function publishing(ctx, project) {
  const connected = await connectedIds(ctx, project);
  const able = connected.filter((id) => providerOf(id).can.includes("publish"));
  const rights = new Map(await Promise.all(able.filter((id) => providerOf(id).asksRight).map(async (id) => [id, await rightsOf(ctx, id)])));
  const isOpen = (entry) => Boolean(entry) && entry.value !== false;
  const opens = (id, link) => !rights.has(id) || isOpen(rights.get(id)[link]);
  const ids = able.filter((id) => !rights.has(id) || Object.values(rights.get(id)).some(isOpen));
  return {
    connected, ids,
    serving(account) {
      const found = servingAll(account, "publish", ids).filter((id) => opens(id, account.links[id]));
      const wanted = account.prefer?.publish;
      return wanted && found.some((id) => serviceOf(id) === serviceOf(wanted)) ? found : [...found].sort((a, b) => Number(isHeldHere(a)) - Number(isHeldHere(b)));
    },
    readOnly: (account) => servingAll(account, "publish", able).find((id) => rights.get(id)?.[account.links[id]]?.value === false) || null,
  };
}

// Where a file from the device goes for the accounts `service` publishes: to it, or to one that gives a public address. null when nothing connected can take it.
export function storageFor({ connected }, service) {
  const able = connected.filter((id) => providerOf(id).can.includes("media"));
  return able.find((id) => id === service) || able.find((id) => !service || !providerOf(id).privateFiles) || null;
}
export const throughProject = (name) => `${name} cannot take a file from this device directly. Put it in this project's Files, then choose it with “From the project”.`;

// A key saved by an older version of Social has never been asked whether it can publish.
export async function learnRights(ctx, project) {
  const unread = [];
  for (const id of (await connectedIds(ctx, project)).filter((item) => providerOf(item).asksRight)) if (!Object.keys(await rightsOf(ctx, id)).length) unread.push(id);
  if (!unread.length) return;
  let timer;
  const read = Promise.all(unread.map(async (id) => (await clientOf(ctx, id)).accounts().catch((failure) => { if (!failure.statusCode) throw failure; })));
  await Promise.race([read, new Promise((resolve) => { timer = setTimeout(resolve, LEARN_MS); })]).finally(() => clearTimeout(timer));
}
