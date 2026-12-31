// The services this plugin can talk to. Everything else asks here and never names one. README, "Add a service", describes the interface.
import { fail } from "../errors.js";
import buffer from "./buffer/index.js";
import facebook from "./facebook.js";
import instagram from "./instagram.js";
import linkedin from "./linkedin.js";
import threads from "./threads.js";
import twitterapis from "./twitterapis.js";
import x from "./x.js";
import youtube from "./youtube.js";
import zernio from "./zernio/index.js";

export const PROVIDERS = [zernio, instagram, facebook, threads, youtube, x, twitterapis, buffer, linkedin];
// The link of an account to a service that knows accounts by their handle alone.
export const BY_HANDLE = "handle";

// Every function below takes the id of a service or of one of its connections, "zernio" or "zernio.k3x9a2": see connections.js.
export const serviceOf = (id) => String(id).split(".")[0];
export const providerOf = (id) => PROVIDERS.find((provider) => provider.id === serviceOf(id)) || null;
export const isByHandle = (id) => providerOf(id)?.byHandle === true;
export const givesFollowers = (id) => providerOf(id)?.followers !== false;
export const isPaid = (id) => providerOf(id)?.paid === true;
// Social itself keeps the posts planned with this service, and sends them.
export const isHeldHere = (id) => providerOf(id)?.holds === true;
export const networksOf = (id) => providerOf(id)?.networks || [];
export const nameOf = (id) => providerOf(id)?.name || "The service";

export function knownProvider(id) {
  const provider = providerOf(id);
  if (!provider) throw fail("Unknown service.", 404);
  return provider;
}

// The connections that can do `ability` for an account, the user's choice first. The choice is a service: it holds when the project changes connection.
export function servingAll(account, ability, connected) {
  const able = PROVIDERS.filter(({ can }) => can.includes(ability)).flatMap((provider) => connected.filter((id) => serviceOf(id) === provider.id && account.links?.[id]));
  const choice = account.prefer?.[ability === "publish" ? "publish" : "stats"];
  const wanted = choice && able.find((id) => serviceOf(id) === serviceOf(choice));
  return wanted ? [wanted, ...able.filter((id) => id !== wanted)] : able;
}
export const serving = (account, ability, connected) => servingAll(account, ability, connected)[0] || null;
