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
    if (data.error) reject(Object.assign(new Error(data.error), { status: data.status, code: data.code }));
    else resolve(data.result);
  } else if (data?.type === "noyau:progress") pending.get(data.id)?.progress?.(data.progress);
  // Without an id: a notification was opened while this page was already shown.
  else if (data?.type === "noyau:item") openers.forEach((open) => open());
  else if (data?.type === "noyau:context" && data.context) applyContext(data.context);
});

// A reply that never comes (Noyau restarting, a page replaced under it) must end in an error the page can retry.
export const READ_MS = 30_000;
export const WRITE_MS = 150_000;
// The buttons of a service wait for this answer.
const CONNECT_MS = 5000;
export const TIMEOUT_TEXT = "Noyau did not answer. Try again in a moment.";
const LIMITS = { "noyau:context": READ_MS, "noyau:item": READ_MS, "noyau:core": READ_MS };

// Without a limit: what waits for the user (a file to send or save, a page to open).
function call(type, payload = {}, progress, limit = LIMITS[type] ?? null) {
  const id = `m${++counter}`;
  return new Promise((resolve, reject) => {
    const timer = limit && setTimeout(() => { if (pending.delete(id)) reject(Object.assign(new Error(TIMEOUT_TEXT), { status: 504 })); }, limit);
    const done = (settle) => (value) => { clearTimeout(timer); settle(value); };
    pending.set(id, { resolve: done(resolve), reject: done(reject), progress });
    window.parent.postMessage({ ...payload, type, id }, "*");
  });
}

// Noyau's design tokens and theme on the page root.
export function applyContext(context) {
  const root = document.documentElement;
  for (const [name, value] of Object.entries(context.tokens || {})) root.style.setProperty(name, value);
  root.dataset.theme = context.theme === "light" ? "light" : "dark";
}

const send = (method) => (path, body) => call("noyau:request", { path, method, ...(method === "GET" ? {} : { body }) }, undefined, method === "GET" ? READ_MS : WRITE_MS);

export const noyau = {
  context: () => call("noyau:context"),
  projects: async () => (await call("noyau:core", { op: "projects.list" })).projects,
  // One image of a video of the project's files, drawn by Noyau. null when this browser cannot read it.
  videoStill: async (projectId, name) => (await call("noyau:core", { op: "projects.videoStill", args: { projectId, name } })).still,
  download: (content, filename, mimeType) => call("noyau:download", { content, filename, mimeType }),
  // A photo or video picked on the device, handed to the plugin's server: { id, name, type, size }.
  upload: (file, progress) => call("noyau:upload", { file }, progress),
  // What a notification asked this page to show, once. null most of the time.
  item: () => call("noyau:item"),
  // The key of a service, created by an agent once Noyau has asked: { available, setup: { status, error } or null }. "start" lasts as long as Noyau's dialog.
  connect: (op, service, project) => call("noyau:connect", { op, service, project }, undefined, op === "status" ? CONNECT_MS : null),
  // Tells Noyau which voice link this page followed and what it shows now: only then does the assistant say it is open.
  opened: (link, showing) => call("noyau:opened", { link, showing }, undefined, READ_MS),
  onItem: (open) => { openers.add(open); return () => openers.delete(open); },
  open: (url) => call("noyau:open", { url }),
  // The browser of a project, where a person signs in to each network. An older Noyau opens its Projects page.
  projectBrowser: (project) => call("noyau:navigate", { view: "projects", project, tab: "browser" }),
  // What only a person may give (a consent, a network's key, the start of the comments): Noyau asks in its own window. { confirmed }
  comments: (ask) => call("noyau:comments", ask),
  get: send("GET"), post: send("POST"), put: send("PUT"), patch: send("PATCH"), delete: send("DELETE"),
};

export const withQuery = (path, params) => `${path}?${new URLSearchParams(Object.entries(params).filter(([, value]) => value != null))}`;
