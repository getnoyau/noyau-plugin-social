// Requests run at the same time in one process: each read-then-write waits for the one before it.
const queues = new Map();

export function exclusive(name, work) {
  const run = (queues.get(name) || Promise.resolve()).then(work);
  const tail = run.catch(() => {});
  queues.set(name, tail);
  tail.then(() => { if (queues.get(name) === tail) queues.delete(name); });
  return run;
}
