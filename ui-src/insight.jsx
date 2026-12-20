// What the Audit and Trends pages share: a page prepared in the background, followed until it is ready.
import { useCallback, useEffect, useRef, useState } from "react";
import { noyau, withQuery } from "./bridge.js";
import { Icon, Skeleton } from "./ui.jsx";
import "./insight.css";

const POLL_MS = 2000;
export const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function useInsight(path, params) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const asked = useRef(0);
  const query = withQuery(path, params);
  const load = useCallback(async () => {
    const ticket = ++asked.current;
    try { const reply = await noyau.get(query); if (ticket === asked.current) { setData(reply); setError(""); } }
    catch (failure) { if (ticket === asked.current) setError(failure.message); }
  }, [query]);
  useEffect(() => { load(); return () => { asked.current += 1; }; }, [load]);
  const running = data?.running === true;
  useEffect(() => {
    if (!running) return undefined;
    const timer = setTimeout(load, POLL_MS);
    return () => clearTimeout(timer);
  }, [running, load, data, error]);
  // An action answers with the new page, or with nothing: the page is then read again.
  const act = async (work) => {
    asked.current += 1;
    setError("");
    try { const reply = await work(); if (reply?.trends || reply?.posts) setData(reply); else await load(); return true; }
    catch (failure) { setError(failure.message); return false; }
  };
  return { data, error, load, act, setData };
}

// Links leave through Noyau: the frame itself opens nothing.
export const Outside = ({ url, children, label }) => (url
  ? <a className="outside" href={url} aria-label={label} onClick={(event) => { event.preventDefault(); noyau.open(url); }}><span>{children}</span><Icon name="external" size={12} /></a>
  : <span className="outside"><span>{children}</span></span>);

export const Preparing = ({ children }) => <div className="stack" aria-busy="true">
  <p className="note" role="status">{children}</p>
  {[0, 1, 2].map((index) => <div key={index} className="panel insight-loading"><Skeleton width="40%" height={18} /><Skeleton /><Skeleton width="80%" /></div>)}
</div>;
