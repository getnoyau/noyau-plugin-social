// The key of a service made by an agent in the person's own browser. Noyau asks, does it and saves the key: this page only starts it and follows it.
import { useCallback, useEffect, useRef, useState } from "react";
import { noyau } from "./bridge.js";
import { Banner, Button, Icon } from "./ui.jsx";

const POLL_MS = 5000;
const NONE = { available: false, setup: null, stored: false, locked: false };
const UNKNOWN = { ...NONE, asking: true };
const UNDER_WAY = ["working", "vault-locked"];
export const isUnderWay = ({ setup }) => UNDER_WAY.includes(setup?.status);

// Two parts of a page ask the same thing, one a moment after the other: Noyau is asked once.
const SHARED_MS = 1000;
const asked = new Map();
function statusOf(service, project) {
  const key = `${service}/${project}`;
  if (!asked.has(key)) asked.set(key, noyau.connect("status", service, project).finally(() => setTimeout(() => asked.delete(key), SHARED_MS)));
  return asked.get(key);
}

// `stored`: the vault of the project has the key of this service, `locked`: it has to be unlocked first. An older Noyau does not say.
// `offered`: the service has such a flow and this project has no connection to it. A Noyau that does not know it answers with an error: the form is all there is.
export function useAgentKey(service, project, offered, onConnected) {
  const [state, setState] = useState(UNKNOWN);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const done = useRef(onConnected);
  done.current = onConnected;
  // Read again only when this page saw the work under way or started it: what Noyau says of an older one changes nothing.
  const followed = useRef(false);
  const take = useCallback(({ available = false, setup = null, stored = false, locked = false } = {}) => {
    const next = { available: available === true, setup, stored: stored === true, locked: locked === true };
    if (isUnderWay(next)) followed.current = true;
    if (setup?.status === "connected" && followed.current) { followed.current = false; done.current(); }
    setState(next);
  }, []);
  useEffect(() => {
    setState(UNKNOWN);
    if (!offered) return undefined;
    let active = true;
    statusOf(service, project).then((reply) => { if (active) take(reply); }, () => { if (active) setState(NONE); });
    return () => { active = false; };
  }, [service, project, offered, take]);
  const waiting = offered && isUnderWay(state);
  useEffect(() => {
    if (!waiting) return undefined;
    let active = true;
    let timer;
    const ask = async () => {
      if (document.visibilityState === "visible") {
        const reply = await statusOf(service, project).catch(() => null);
        if (active && reply) take(reply);
      }
      if (active) timer = setTimeout(ask, POLL_MS);
    };
    timer = setTimeout(ask, POLL_MS);
    return () => { active = false; clearTimeout(timer); };
  }, [waiting, service, project, take]);
  const start = async () => {
    setBusy(true);
    setError("");
    followed.current = true;
    try { take(await noyau.connect("start", service, project)); } catch (failure) { setError(failure.message); }
    setBusy(false);
  };
  // `asking`: the buttons are not known yet, so none can be pressed by mistake.
  return { ...state, asking: offered && state.asking === true, busy, error, start };
}

const Progress = ({ name, locked, busy, onShow }) => <div className="agent-key" role="status">
  <Icon name={locked ? "lock" : "clock"} /><span>{locked ? `Unlock your vault so that Noyau can save the ${name} key.` : `An agent is creating your ${name} key in your browser.`}</span>
  <Button busy={busy} onClick={onShow}>{locked ? "Unlock" : "Show progress"}</Button>
</div>;

// What is under way, or what went wrong. Nothing before the first click and after a cancellation.
export function AgentKeyState({ name, agent }) {
  const { setup, busy, error, start } = agent;
  if (error) return <div className="panel-body"><Banner>{error}</Banner></div>;
  if (isUnderWay(agent)) return <div className="panel-body"><Progress name={name} locked={setup.status === "vault-locked"} busy={busy} onShow={start} /></div>;
  if (setup?.status === "failed") return <div className="panel-body"><Banner>{setup.error || `The ${name} key could not be created. Try again, or add a key you already have.`}</Banner></div>;
  return null;
}
