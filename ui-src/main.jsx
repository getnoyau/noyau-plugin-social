import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Accounts } from "./accounts.jsx";
import { Audit } from "./audit.jsx";
import { Brand } from "./brand.jsx";
import { applyContext, noyau, withQuery } from "./bridge.js";
import { Calendar } from "./calendar.jsx";
import { Connections } from "./connections.jsx";
import { Overview } from "./overview.jsx";
import { ProfilePreview } from "./profile.jsx";
import { Trends } from "./trends.jsx";
import { Banner, Button, Empty, Skeleton } from "./ui.jsx";
import "./styles.css";

const TABS = [["overview", "Overview"], ["calendar", "Calendar"], ["preview", "Preview"], ["brand", "Brand"], ["audit", "Audit"], ["trends", "Trends"], ["accounts", "Accounts"], ["connections", "Connections"]];
const POLL_MS = 1500;

function Tabs({ value, onChange }) {
  const move = (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const index = (TABS.findIndex(([id]) => id === value) + step + TABS.length) % TABS.length;
    onChange(TABS[index][0]);
    event.currentTarget.children[index].focus();
  };
  const bar = useRef(null);
  useEffect(() => { bar.current.querySelector("[aria-selected=true]").scrollIntoView({ block: "nearest", inline: "nearest" }); }, [value]);
  return <div ref={bar} className="tabs" role="tablist" aria-label="Social" onKeyDown={move}>{TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={id === value} tabIndex={id === value ? 0 : -1} onClick={() => onChange(id)}>{label}</button>)}</div>;
}

function App() {
  const [projects, setProjects] = useState(null);
  const [networks, setNetworks] = useState([]);
  const [project, setProject] = useState("");
  const [tab, setTab] = useState("overview");
  const [filters, setFilters] = useState({ network: null, compare: 7, range: 30 });
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [startError, setStartError] = useState("");
  const [item, setItem] = useState(null);
  const [refreshed, setRefreshed] = useState(0);
  const asked = useRef(0);

  const start = useCallback(() => {
    setStartError("");
    Promise.all([noyau.projects(), noyau.get("/prefs")]).then(([list, prefs]) => {
      setNetworks(prefs.networks);
      setProject(list.some(({ id }) => id === prefs.project) ? prefs.project : list[0]?.id || "");
      setProjects(list);
    }, (failure) => setStartError(failure.message));
  }, []);
  useEffect(() => { noyau.context().then(applyContext, () => {}); start(); }, [start]);

  // Only the last request counts: a slow answer never replaces the figures of a newer choice.
  const load = useCallback(async () => {
    if (!project) return;
    const ticket = ++asked.current;
    try {
      const reply = await noyau.get(withQuery("/dashboard", { project, ...filters }));
      if (ticket === asked.current) { setData(reply); setError(""); }
    } catch (failure) { if (ticket === asked.current) setError(failure.message); }
  }, [project, filters]);
  useEffect(() => { load(); }, [load]);
  const running = data?.sync.running === true;
  useEffect(() => {
    if (!running) return undefined;
    const timer = setTimeout(load, POLL_MS);
    return () => clearTimeout(timer);
  }, [running, load, data]);

  const choose = (id) => { asked.current += 1; setProject(id); setData(null); setError(""); setFilters((before) => ({ ...before, network: null })); noyau.put("/prefs", { project: id }).catch(() => {}); };
  // A notification about a post names its project and the post.
  const opened = useRef(null);
  opened.current = async () => {
    const [target, id] = String((await noyau.item().catch(() => null)) || "").split("/");
    if (!id || !projects.some((entry) => entry.id === target)) return;
    if (target !== project) choose(target);
    setTab("calendar");
    setItem({ id, project: target });
  };
  const ready = Boolean(projects);
  useEffect(() => { if (!ready) return undefined; opened.current(); return noyau.onItem(() => opened.current()); }, [ready]);
  const refresh = () => { setRefreshed((before) => before + 1); noyau.post("/refresh").then(load, (failure) => setError(failure.message)); };

  if (startError) return <main className="page"><Banner action={<Button onClick={start}>Try again</Button>}>{startError}</Banner></main>;
  if (!projects) return <main className="page" aria-busy="true"><Skeleton width={220} height={32} /><Skeleton height={120} /></main>;
  if (!projects.length) return <main className="page"><Empty title="No project yet">Create a project in Noyau, then come back to follow its social accounts.</Empty></main>;
  return <main className="page">
    <header className="top">
      <label className="project"><span className="caption">Project</span><select aria-label="Project" value={project} onChange={(event) => choose(event.target.value)}>{projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label>
      <Button icon="refresh" busy={running} onClick={refresh}>Refresh</Button>
    </header>
    <Tabs value={tab} onChange={(next) => { setItem(null); setTab(next); }} />
    {tab === "overview" && <Overview data={data} error={error} filters={filters} refreshing={running} onRetry={load} onOpen={setTab} onFilter={(change) => setFilters((before) => ({ ...before, ...change }))} />}
    {tab === "calendar" && <Calendar key={project} project={project} refreshed={refreshed} item={item?.project === project ? item : null} onOpen={setTab} />}
    {tab === "preview" && <ProfilePreview key={project} project={project} refreshed={refreshed} onOpen={setTab} />}
    {tab === "brand" && <Brand key={project} project={project} />}
    {tab === "audit" && <Audit key={project} project={project} onOpen={setTab} />}
    {tab === "trends" && <Trends key={project} project={project} />}
    {tab === "accounts" && <Accounts key={project} project={project} networks={networks} sync={data?.sync} onChanged={load} />}
    {tab === "connections" && <Connections key={project} project={project} onChanged={load} onOpen={setTab} />}
  </main>;
}

createRoot(document.getElementById("root")).render(<App />);
