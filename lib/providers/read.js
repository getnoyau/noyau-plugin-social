// What the read-only services share: one request with its errors in this plugin's words, and one reply for several accounts.
const STATUS = { key: 422, access: 422, rights: 422, none: 422, gone: 404, busy: 429, refused: 502, down: 502 };
export const STOPPING = ["key", "access", "busy"];
const LATER = "The last figures are kept, and the next update will try again.";

const standard = (name, credential) => ({
  key: `${name} refused the ${credential}: it expired, was revoked or is incomplete. Create a new one and enter it again in Connections.`,
  access: `This ${credential} does not give access to these figures in ${name}.`,
  gone: `${name} does not know this account. Check its handle.`,
  busy: `${name} is limiting requests. ${LATER}`,
  refused: `${name} did not accept the request. ${LATER}`,
  down: `${name} did not answer correctly. ${LATER}`,
});

const codeOfStatus = (status) => ({ 401: "key", 402: "access", 403: "access", 404: "gone", 429: "busy" })[status] || (status < 500 ? "refused" : "down");

// `codeOf(status, body)` names the failure when the status alone does not. `messages`: other words for these, and those of "rights" (a permission is missing, for this account alone) and "none" (the key holds no account), which only a service says. The service's own words never leave this file.
export function reader(ctx, { name, credential, base, headers, codeOf = codeOfStatus, detailOf = () => null, messages = {} }) {
  const said = { ...standard(name, credential), ...messages };
  const fail = (code) => Object.assign(new Error(said[code]), { code, statusCode: STATUS[code] });
  // `status` (0 without an answer) and `detail` (the service's own numbers) let a service that publishes tell a refusal from a silence.
  const ask = async (address, options) => {
    let response;
    let body;
    try {
      response = await ctx.fetch(address, { ...options, headers: { accept: "application/json", ...headers, ...options.headers } });
      body = await response.json().catch(() => null);
    } catch { throw Object.assign(fail("down"), { status: 0 }); }
    if (!response.ok) throw Object.assign(fail(codeOf(response.status, body) || codeOfStatus(response.status)), { status: response.status, detail: detailOf(body) });
    if (!body || typeof body !== "object") throw Object.assign(fail("down"), { status: 0 });
    return body;
  };
  const get = (path, params = {}) => { const query = new URLSearchParams(params).toString(); return ask(`${base}${path}${query ? `?${query}` : ""}`, {}); };
  // `upload`: a file Noyau streams, with its fields, instead of `params`.
  const post = (path, params = {}, upload = null) => ask(`${base}${path}`, upload ? { method: "POST", ...upload } : { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params).toString() });
  const remove = (path) => ask(`${base}${path}`, { method: "DELETE" });
  return { get, post, remove, fail };
}

// Reads the accounts one after the other. One that fails keeps the others; a refused key or a limit stops the rest.
// `work(id, { row, posts, lacks, optional })`: `optional(read)` gives null when only a part of the figures cannot be read, and `lacks` says in words which one and why.
export async function each(ids, work) {
  const reply = { rows: [], totals: {}, partial: [], errors: {}, lacking: {}, limited: false };
  let stopped = null;
  for (const id of ids) {
    if (stopped) { reply.errors[id] = stopped; continue; }
    const tools = {
      row: (date, values) => reply.rows.push({ account: id, date, ...known(values) }),
      posts: (list) => { reply.totals[id] = list.map(({ id: post, at, ...values }) => ({ id: String(post), at, ...known(values) })); },
      lacks: (reason) => { reply.lacking[id] = reason; },
      async optional(read) {
        try { return await read(); } catch (failure) {
          if (!failure.statusCode) throw failure;
          if (!reply.partial.includes(id)) reply.partial.push(id);
          return null;
        }
      },
    };
    try { await work(id, tools); } catch (failure) {
      if (!failure.statusCode) throw failure;
      reply.errors[id] = { message: failure.message, code: failure.code };
      if (STOPPING.includes(failure.code)) stopped = reply.errors[id];
    }
  }
  return reply;
}

// A whole number of zero or more, also when the service writes it as text. Anything else is unknown, never 0.
export function number(value) {
  const read = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(read) && read >= 0 ? read : null;
}
export const sum = (...values) => { const found = values.map(number).filter((value) => value !== null); return found.length ? found.reduce((total, value) => total + value, 0) : null; };
const known = (values) => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null && value !== undefined));

// Several requests at once, a few at a time, in the order of `items`.
export async function some(items, size, work) {
  const results = [];
  for (let index = 0; index < items.length; index += size) results.push(...await Promise.all(items.slice(index, index + size).map(work)));
  return results;
}
