// The Connections page of a project: every service, the connection this project uses, the others it could use, and the accounts it gives access to.
import { allProjects } from "./accounts.js";
import { clientOf, connectionName, connectionsOf, isNamed, nameAfter } from "./connections.js";
import { heldPosts } from "./posts.js";
import { PROVIDERS, serviceOf } from "./providers/index.js";

// Accounts a connection gives access to; its error, if any, is returned as text.
export async function accountsOf(ctx, connection) {
  const client = connection && await clientOf(ctx, connection.id);
  if (!client) return { connected: false, accounts: [], error: null };
  try { return { connected: true, accounts: await client.accounts(), error: null }; }
  catch (error) { return { connected: true, accounts: [], error: error.statusCode ? error.message : "The accounts could not be read. Try again." }; }
}

// Whether a key that may only read can also publish, in one sentence for the page.
function publishText({ asksRight, publishNote, publishHint, unsaidNote }, accounts) {
  if (!asksRight || !accounts.length) return null;
  if (accounts.some(({ publishes }) => publishes)) return publishNote;
  // `neverSaid`: the service will not say it later either.
  const unknown = accounts.filter(({ publishes }) => publishes !== false);
  if (unknown.length && unknown.every(({ neverSaid }) => neverSaid)) return unsaidNote(unknown.length);
  return accounts.every(({ publishes }) => publishes === false) ? `This key only reads figures. ${publishHint}` : "Social does not know yet whether this key can publish. It asks again at the next update.";
}

export async function services(ctx, project = null) {
  const projects = (await allProjects(ctx)).filter(({ accounts }) => accounts.length).map(({ project: id }) => id);
  // `there`: those their service will publish whatever happens here.
  const [of, held, there] = await Promise.all([connectionsOf(ctx, project, projects), project ? heldPosts(ctx, project) : new Map(), project ? heldPosts(ctx, project, ({ isThere }) => isThere) : new Map()]);
  const names = new Map(await Promise.all([...held.keys()].map(async (id) => [id, await connectionName(ctx, id)])));
  return { services: await Promise.all(PROVIDERS.map(async (provider) => {
    const { id, name, site, description, networks, can, credential, byHandle = false, paid = false, creates = false, holds = false, handsOver = false, asksRight = false } = provider;
    const { connection, choices } = of(id);
    const reply = await accountsOf(ctx, connection);
    // A key saved before connections had names.
    if (connection && !reply.error && !await isNamed(ctx, connection.id)) { await nameAfter(ctx, connection.id, reply.accounts); connection.name = await connectionName(ctx, connection.id); }
    return {
      id, name, site, description, networks, credential,
      // A key that can only read does not publish, whatever the service can do. Nothing is said while the service has not answered.
      can: asksRight && reply.accounts.length && reply.accounts.every(({ publishes }) => publishes === false) ? can.filter((ability) => ability !== "publish") : can,
      byHandle, paid, creates, holds, handsOver, connection, choices, ...reply, note: publishText(provider, reply.accounts),
      // Posts still to come, by the connection that holds them: they stay there when the project changes.
      held: [...held].filter(([key]) => serviceOf(key) === id).flatMap(([key, count]) => {
        const isLost = holds && key !== connection?.id && !choices.some((item) => item.id === key);
        const out = isLost ? there.get(key) || 0 : count;
        return [{ count: out }, { count: count - out, lost: true }].filter((item) => item.count).map((item) => ({ id: key, name: names.get(key), ...item }));
      }),
    };
  })) };
}
