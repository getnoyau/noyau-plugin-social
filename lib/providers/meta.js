// The errors of Meta's Graph API, shared by Instagram and Facebook. developers.facebook.com/docs/graph-api/guides/error-handling
const KEY = [102, 190];
const ACCESS = [3, 10];
const BUSY = [4, 17, 32, 613];

export function metaCode(status, body) {
  const code = body?.error?.code;
  if (KEY.includes(code)) return "key";
  if (ACCESS.includes(code) || (code >= 200 && code < 300)) return "access";
  if (BUSY.includes(code) || (code >= 80000 && code < 80100)) return "busy";
  return status === 400 ? "refused" : null;
}

// Whether Meta said no. Without an answer, or with a failure of its own, nobody knows what was done.
export const isClear = ({ status, detail }) => status >= 400 && status < 500 && Boolean(detail) && !(detail.code < 3);
// Meta's own numbers for a failure. Its words stay out: they can quote the request.
export const metaDetail = (body) => (body?.error ? { code: body.error.code, subcode: body.error.error_subcode } : null);
