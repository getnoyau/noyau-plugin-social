// What happens by itself when a project is opened in Social.
import { addAccounts, allAccounts, neverHadAccounts } from "./accounts.js";
import { readFile } from "./agents.js";
import { exclusive } from "./queue.js";
import { requestRun } from "./sync.js";

// The version of the plugin that last asked for a run on opening.
const VERSION = "version";

// A project that never had accounts takes those its agents list, once: a project left empty by the user stays empty.
async function addFromAgents(ctx, project) {
  if (!await neverHadAccounts(ctx, project)) return false;
  const file = await readFile(ctx, project);
  if (!file?.accounts.length) return false;
  return (await addAccounts(ctx, project, file.accounts, { first: true })).length > 0;
}

// After an update of the plugin, figures it can now read do not wait for the next run. Not forced: what was read today is not asked again.
export const openProject = (ctx, project) => exclusive(`open/${ctx.profile?.id}`, async () => {
  const added = await addFromAgents(ctx, project);
  const { version } = ctx.plugin;
  const updated = (await ctx.storage.get(VERSION))?.version !== version;
  if (added || (updated && (await allAccounts(ctx)).length)) await requestRun(ctx);
  if (updated) await ctx.storage.set(VERSION, { version });
});
