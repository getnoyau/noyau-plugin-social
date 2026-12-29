// Social 0.9.0 and older could link a Buffer channel by its name, which another account can have too. Such a link is never undone here: the person is asked to look at it, once.
import { sameHandle, sameKind } from "./networks.js";

// The channel an account is linked to when its address does not say it is that account, or null. `service`: one entry of the Connections page, already read: nothing more is asked.
export function linkToCheck(service, account) {
  const id = service.connection?.id;
  const link = account.links?.[id];
  if (service.id !== "buffer" || !link || account.checked?.[id] === link) return null;
  const channel = service.accounts.find((item) => item.id === link);
  if (!channel || (!channel.unknown && sameHandle(channel.handle, account.handle) && sameKind(channel.handle, account.handle))) return null;
  return { connection: id, link, name: channel.name || null, handle: channel.unknown ? null : channel.handle };
}
