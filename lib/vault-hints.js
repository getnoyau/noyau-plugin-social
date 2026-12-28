// What the person put aside on the Accounts and Connections pages of a project: a key of its vault, or an account to follow.
// Whether the vault has a key is asked of Noyau by the page, and never kept here.
import { fail } from "./errors.js";
import { projectKey } from "./project.js";
import { PROVIDERS } from "./providers/index.js";
import { exclusive } from "./queue.js";

const FOLLOW = "/follow";
const HINTS = new Set(PROVIDERS.filter(({ creates, byHandle }) => creates || byHandle).flatMap(({ id }) => [id, `${id}${FOLLOW}`]));
const keyOf = (project) => projectKey(project).replace(/^project\./, "vault-hints.");

export const vaultHints = async (ctx, project) => ({ dismissed: (await ctx.storage.get(keyOf(project)))?.dismissed || [] });

export const dismissVaultHint = (ctx, { project, hint } = {}) => exclusive(`vault-hints/${ctx.profile?.id}/${project}`, async () => {
  if (!HINTS.has(hint)) throw fail("Unknown suggestion.");
  const dismissed = [...new Set([...(await vaultHints(ctx, project)).dismissed, hint])];
  await ctx.storage.set(keyOf(project), { dismissed });
  return { dismissed };
});
