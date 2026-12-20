// postMessage bridge to Noyau. The page has an opaque origin and no network: everything goes through the parent window.
let counter = 0;
const pending = new Map();
const openers = new Set();

window.addEventListener("message", (event) => {
  if (event.source !== window.parent) return;
  const data = event.data;
  if (data?.type === "noyau:result" && pending.has(data.id)) {
    const { resolve, reject } = pending.get(data.id);
    pending.delete(data.id);
    if (data.error) reject(Object.assign(new Error(data.error), { status: data.status }));
    else resolve(data.result);
  } else if (data?.type === "noyau:progress") pending.get(data.id)?.progress?.(data.progress);
  // Without an id: a notification was opened while this page was already shown.
  else if (data?.type === "noyau:item") openers.forEach((open) => open());
  else if (data?.type === "noyau:context" && data.context) applyContext(data.context);
});

function call(type, payload = {}, progress) {
  const id = `m${++counter}`;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, progress });
    window.parent.postMessage({ ...payload, type, id }, "*");
  });
}

// Noyau's design tokens and theme on the page root.
export function applyContext(context) {
  const root = document.documentElement;
  for (const [name, value] of Object.entries(context.tokens || {})) root.style.setProperty(name, value);
  root.dataset.theme = context.theme === "light" ? "light" : "dark";
}

// Noyau refuses a JSON body that is null: an action without data sends an empty object.
const send = (method) => (path, body) => call("noyau:request", { path, method, ...(method === "GET" ? {} : { body: body ?? {} }) });

export const noyau = {
  context: () => call("noyau:context"),
  projects: async () => (await call("noyau:core", { op: "projects.list" })).projects,
  download: (content, filename, mimeType) => call("noyau:download", { content, filename, mimeType }),
  // A photo or video picked on the device, handed to the plugin's server: { id, name, type, size }.
  upload: (file, progress) => call("noyau:upload", { file }, progress),
  // What a notification asked this page to show, once. null most of the time.
  item: () => call("noyau:item"),
  onItem: (open) => { openers.add(open); return () => openers.delete(open); },
  open: (url) => call("noyau:open", { url }),
  get: send("GET"), post: send("POST"), put: send("PUT"), patch: send("PATCH"), delete: send("DELETE"),
};

export const withQuery = (path, params) => `${path}?${new URLSearchParams(Object.entries(params).filter(([, value]) => value != null))}`;
