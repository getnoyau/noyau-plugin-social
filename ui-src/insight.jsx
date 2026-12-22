// What the Audit and Trends pages share: a page prepared in the background, followed until it is ready.
import { useEffect } from "react";
import { noyau, withQuery } from "./bridge.js";
import { usePage } from "./kept.js";
import { Icon, Skeleton } from "./ui.jsx";
import "./insight.css";

const POLL_MS = 2000;
export const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function useInsight(name, project, refreshed, params = {}) {
  const group = `${name}/${project}`;
  const { data, error, readError, busy, load, stop, setData, setError } = usePage([group, ...Object.values(params).map((value) => value || "all")].join("/"), async (show) => { show(await noyau.get(withQuery(`/${name}`, { project, ...params }))); }, { group, again: refreshed });
  const running = data?.running === true;
  useEffect(() => {
    if (!running || busy) return undefined;
    const timer = setTimeout(load, POLL_MS);
    return () => clearTimeout(timer);
  }, [running, busy, load]);
  // An action answers with the new page, or with nothing: the page is then read again.
  const act = async (work) => {
    stop();
    try { const reply = await work(); if (reply?.trends || reply?.posts) setData(reply); else await load(); return true; }
    catch (failure) { setError(failure.message); return false; }
  };
  return { data, error, readError, actError: readError ? "" : error, busy, load, act, setData };
}

// Links leave through Noyau: the frame itself opens nothing.
export const Outside = ({ url, children, label }) => (url
  ? <a className="outside" href={url} aria-label={label} onClick={(event) => { event.preventDefault(); noyau.open(url); }}><span>{children}</span><Icon name="external" size={12} /></a>
  : <span className="outside"><span>{children}</span></span>);

export const Preparing = ({ children }) => <div className="stack" aria-busy="true">
  <p className="note" role="status">{children}</p>
  {[0, 1, 2].map((index) => <div key={index} className="panel insight-loading"><Skeleton width="40%" height={18} /><Skeleton /><Skeleton width="80%" /></div>)}
</div>;
