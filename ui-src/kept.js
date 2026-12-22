// What each page last showed, kept for as long as Social stays open: a page comes back as it was, then is read again behind.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

const MOST = 200;
const pages = new Map();
const turns = new Map();
const choices = new Map();
const listeners = new Set();

const told = () => { for (const listener of listeners) listener(); };
const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
const take = (key) => { const turn = (turns.get(key) || 0) + 1; turns.set(key, turn); return turn; };

export const kept = (key) => pages.get(key);
export function keep(key, value) {
  pages.delete(key);
  pages.set(key, value);
  if (pages.size > MOST) pages.delete(pages.keys().next().value);
  told();
}
// Pages of a project that an action made wrong, not only old.
export function forget(project, names) {
  for (const key of [...pages.keys()]) { const [name, owner] = key.split("/"); if (owner === project && names.includes(name)) pages.delete(key); }
  told();
}

// One reading of a page. `read(show)` shows what it gets, and may return an error that leaves the page usable.
// Only the last reading or edit of a page counts. A page left before its answer still gets it.
export async function readPage(key, read, { group } = {}) {
  const turn = take(key);
  const mine = () => turns.get(key) === turn;
  const show = (value) => {
    if (!mine()) return false;
    const next = typeof value === "function" ? value(pages.get(key)) : value;
    keep(key, next);
    if (group) keep(group, next);
    return true;
  };
  let error = "";
  try { error = await read(show) || ""; } catch (failure) { error = failure.message; }
  return { mine: mine(), error };
}

// `key` names the project first, then the filters. `group` is shown until a new filter has its own answer.
export function usePage(key, read, { group, again } = {}) {
  const data = useSyncExternalStore(subscribe, () => pages.get(key) ?? pages.get(group) ?? null);
  const [state, setState] = useState({ key, error: "", busy: true });
  const reader = useRef(read);
  reader.current = read;
  const load = useCallback(async (options) => {
    setState((before) => (before.key === key ? { ...before, busy: true } : { key, error: "", busy: true }));
    const reply = await readPage(key, (show) => reader.current(show, options), { group });
    if (reply.mine) setState((before) => (before.key === key ? { key, error: reply.error, busy: false } : before));
  }, [key, group]);
  useEffect(() => { load(); }, [load, again]);
  // An action is starting: an answer asked before it must not undo it.
  const stop = useCallback(() => { take(key); setState({ key, error: "", busy: false }); }, [key]);
  const setData = useCallback((value) => {
    stop();
    const next = typeof value === "function" ? value(pages.get(key)) : value;
    keep(key, next);
    if (group) keep(group, next);
  }, [key, group, stop]);
  const setError = useCallback((error) => setState((before) => ({ ...before, key, error, acted: true })), [key]);
  const own = state.key === key;
  // `readError` is the part of `error` that reading the page again can solve; the rest comes from an action.
  return { data, error: own ? state.error : "", readError: own && !state.acted ? state.error : "", busy: own ? state.busy : true, load, stop, setData, setError };
}

// A choice of the user that outlives the tab it was made in.
export function useChoice(key, initial) {
  const [value, setValue] = useState(() => (choices.has(key) ? choices.get(key) : initial));
  return [value, useCallback((next) => { choices.set(key, next); setValue(next); }, [key])];
}
