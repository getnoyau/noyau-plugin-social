// The images of a design bible, drawn small for the page and large for the viewer. A few at a time, each once.
import { useEffect, useState } from "react";
import { noyau } from "./bridge.js";

export const SMALL = 640;
export const LARGE = 1800;
const AT_ONCE = 4;
const cache = new Map();
const waiting = [];
let running = 0;

function next() {
  while (running < AT_ONCE && waiting.length) {
    running += 1;
    waiting.shift()().finally(() => { running -= 1; next(); });
  }
}
function read(key, project, source, width) {
  if (!cache.has(key)) {
    const drawn = new Promise((resolve) => {
      waiting.push(() => noyau.post("/design-bible/image", { project, source, width }).then(({ data }) => resolve({ data }), (failure) => { cache.delete(key); resolve({ error: failure.message }); }));
    });
    cache.set(key, drawn);
    next();
  }
  return cache.get(key);
}
// The files may have changed: the next look reads them again.
export const forgetImages = (project) => { for (const key of [...cache.keys()]) if (key.startsWith(`${project} `)) cache.delete(key); };

// { data } or { error }, null until then. `reading` changes when the document was read again.
export function useBibleImage(project, source, width, reading) {
  const key = `${project} ${width} ${source}`;
  const [state, setState] = useState(null);
  useEffect(() => {
    let active = true;
    read(key, project, source, width).then((found) => { if (active) setState({ key, ...found }); });
    return () => { active = false; };
  }, [key, project, source, width, reading]);
  return state?.key === key ? state : null;
}
