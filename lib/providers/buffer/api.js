// The GraphQL API of Buffer (developers.buffer.com): one request, its count, and its errors in this plugin's words.
import { learn, spend, stop } from "./budget.js";

const API_URL = "https://api.buffer.com";
const SCOPE = /\b(?:posts|account|assets):(?:read|write)\b|\binsightsRead\b/;

export const problem = (message, code, statusCode = 422, more = {}) => Object.assign(new Error(message), { code, statusCode, ...more });
export const refusedKey = () => problem("Buffer refused the API key: it was replaced, revoked or is incomplete. Create a new one in Buffer and enter it again in Connections.", "key");
export const missingScope = (scope) => problem(`This Buffer key lacks the permission ${scope}. In Buffer, create a key with it, then replace the key in Connections.`, "access");
// `reason`: the error Buffer did give, when it says nothing of the rest of the request.
export const unsure = (reason = null) => problem("Buffer did not confirm the request.", "unsure", 502, { reason });
export const down = () => problem("Buffer did not answer correctly. The last state is kept, and the next update will try again.", "down", 502);
// Buffer names the missing permission in a header or in its message; otherwise it is the one this request needs.
export const scopeOf = (response, text, needed) => SCOPE.exec(response.headers.get("www-authenticate") || "")?.[0] || SCOPE.exec(text || "")?.[0] || needed;
export const secondsOf = (response) => Number(response.headers.get("retry-after")) || 0;

export const https = (value) => (/^https:\/\//.test(value || "") ? value : null);
// Text of Buffer about the user's own post, such as the reason of a network: one line, without ids.
export const clean = (text) => String(text || "").replace(/\b[a-f0-9]{24}\b/gi, "").replace(/\s+/g, " ").trim().slice(0, 300);

export function api(ctx, key) {
  // Gives { data, missing }, `missing` being the aliases of the request that Buffer does not know.
  // `needs`: the permission it takes. `write`: it changes something, so no answer is not a refusal. `urgent`: the user is waiting.
  // `parts`: the aliases of a write that changes several things, to know whether an error leaves one of them done.
  return async function ask(query, variables, { needs, write = false, urgent = write, parts = [] }) {
    await spend(ctx, { urgent });
    let response;
    let body;
    try {
      response = await ctx.fetch(API_URL, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ query, variables }) });
      body = await response.json().catch(() => null);
    } catch { throw write ? unsure() : down(); }
    await learn(ctx, response.headers);
    const errors = Array.isArray(body?.errors) ? body.errors : [];
    const found = (code) => errors.find(({ extensions }) => extensions?.code === code);
    // An error with a path happened while the request ran: the parts it does not name may be done.
    const failed = new Set(errors.map(({ path }) => path?.[0]).filter(Boolean));
    const refused = (error) => (failed.size && parts.some((name) => !failed.has(name)) ? unsure(error) : error);
    const limit = found("RATE_LIMIT_EXCEEDED");
    if (response.status === 429 || limit) throw refused(await stop(ctx, (limit || errors[0])?.extensions?.window, secondsOf(response)));
    if (response.status === 401 || found("UNAUTHORIZED")) throw refused(refusedKey());
    if (response.status === 403 || found("FORBIDDEN")) throw refused(missingScope(scopeOf(response, found("FORBIDDEN")?.message, needs)));
    if (response.status >= 500 || !body || found("UNEXPECTED")) throw write ? unsure() : down();
    const missing = errors.filter(({ extensions }) => extensions?.code === "NOT_FOUND").map(({ path }) => path?.[0]).filter(Boolean);
    if (errors.length > missing.length || !response.ok || (!body.data && !missing.length)) throw refused(problem("Buffer did not accept the request. Check the post, its files and its accounts.", "refused"));
    return { data: body.data || {}, missing };
  };
}
