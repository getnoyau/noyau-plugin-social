// postMessage bridge: the page asks Noyau to run an action or to use the offline collection, Noyau answers with the result.
let next = 1;
const waiting = new Map();
window.addEventListener("message", (event) => {
  if (event.source !== window.parent || event.data?.type !== "noyau:result") return;
  const done = waiting.get(event.data.id);
  if (done) { waiting.delete(event.data.id); done(event.data); }
});
const ask = (message) => new Promise((resolve) => {
  const id = next++;
  waiting.set(id, resolve);
  window.parent.postMessage({ ...message, id }, "*");
});
const action = (name, payload) => ask({ type: "noyau:action", action: name, payload });
const notes = (op, extra = {}) => ask({ type: "noyau:offline", op, collection: "notes", ...extra });

async function showNotes() {
  const reply = await notes("list");
  document.getElementById("notes").replaceChildren(...(reply.result || []).map((note) => Object.assign(document.createElement("li"), { textContent: note.text })));
}

document.getElementById("note-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = document.getElementById("note");
  if (!input.value.trim()) return;
  await notes("put", { recordId: `n-${Date.now().toString(36)}`, data: { text: input.value.trim() } });
  input.value = "";
  showNotes();
});
document.getElementById("greet").addEventListener("click", async () => {
  const reply = await action("greet", { name: "Sam" });
  document.getElementById("out").textContent = reply.error || `${reply.result.message} (${reply.result.total})`;
});
notes("pull").finally(showNotes);
