import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Accounts } from "./accounts.jsx";
import { Audit } from "./audit.jsx";
import { Brand } from "./brand.jsx";
import { applyContext, noyau, withQuery } from "./bridge.js";
import { Calendar } from "./calendar.jsx";
import { Comments } from "./comments.jsx";
import { Connections } from "./connections.jsx";
import { usePage } from "./kept.js";
import { linkOf } from "./link.js";
import { Overview } from "./overview.jsx";
import { ProjectPicker } from "./project-picker.jsx";
import { ProfilePreview } from "./profile.jsx";
import { Trends } from "./trends.jsx";
import { Banner, Button, Empty, Skeleton } from "./ui.jsx";
import "./styles.css";

const TABS = [["overview", "Overview"], ["calendar", "Calendar"], ["comments", "Comments"], ["preview", "Preview"], ["brand", "Brand"], ["audit", "Audit"], ["trends", "Trends"], ["accounts", "Accounts"], ["connections", "Connections"]];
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
  // On a phone the row scrolls: a side that hides tabs fades out.
  useEffect(() => {
    const node = bar.current;
    const mark = () => {
      node.toggleAttribute("data-before", node.scrollLeft > 1);
      node.toggleAttribute("data-after", node.scrollLeft + node.clientWidth < node.scrollWidth - 1);
    };
    const sized = new ResizeObserver(mark);
    sized.observe(node);
    node.addEventListener("scroll", mark, { passive: true });
    mark();
    return () => { sized.disconnect(); node.removeEventListener("scroll", mark); };
  }, []);
  return <div ref={bar} className="tabs" role="tablist" aria-label="Social" onKeyDown={move}>{TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={id === value} tabIndex={id === value ? 0 : -1} onClick={() => onChange(id)}>{label}</button>)}</div>;
}

function App() {
  const [projects, setProjects] = useState(null);
  const [networks, setNetworks] = useState([]);
  const [project, setProject] = useState("");
  const [tab, setTab] = useState("overview");
  const [filters, setFilters] = useState({ network: null, compare: 7, range: 30 });
  const [startError, setStartError] = useState("");
  const [item, setItem] = useState(null);
  const [refreshed, setRefreshed] = useState(0);
  const [asking, setAsking] = useState(false);
  const [refreshError, setRefreshError] = useState("");

  const start = useCallback(() => {
    setStartError("");
    Promise.all([noyau.projects(), noyau.get("/prefs")]).then(([list, prefs]) => {
      setNetworks(prefs.networks);
      setProject(list.some(({ id }) => id === prefs.project) ? prefs.project : list[0]?.id || "");
      setProjects(list);
    }, (failure) => setStartError(failure.message));
  }, []);
  useEffect(() => { noyau.context().then(applyContext, () => {}); start(); }, [start]);

  const { network, compare, range } = filters;
  const { data, error, busy, load } = usePage(`dashboard/${project}/${network || "all"}/${compare}/${range}`, async (show) => { if (project) show(await noyau.get(withQuery("/dashboard", { project, ...filters }))); }, { group: `dashboard/${project}` });
  const running = data?.sync.running === true;
  useEffect(() => {
    if (!running || busy) return undefined;
    const timer = setTimeout(load, POLL_MS);
    return () => clearTimeout(timer);
  }, [running, busy, load]);

  // Each page comes back at the place it was left.
  const places = useRef(new Map());
  const page = `${project}/${tab}`;
  const leave = () => { places.current.set(page, window.scrollY); setRefreshError(""); };
  useLayoutEffect(() => { window.scrollTo(0, places.current.get(page) || 0); }, [page]);
  const open = (next) => { leave(); setTab(next); if (next === "overview") load(); };
  const choose = (id) => { leave(); setProject(id); setFilters((before) => ({ ...before, network: null })); noyau.put("/prefs", { project: id }).catch(() => {}); };
  const [linked, setLinked] = useState(null);
  const [followed, setFollowed] = useState(null);
  // Said once the tab of the link is really the one on screen.
  useEffect(() => { if (followed?.tab === tab) { noyau.opened(followed.link, TABS.find(([id]) => id === tab)[1]).catch(() => {}); setFollowed(null); } }, [followed, tab]);
  // A notification about a post names its project and the post. A link of the voice assistant names a tab and its filters.
  const opened = useRef(null);
  opened.current = async () => {
    const asked = await noyau.item().catch(() => null);
    const link = linkOf(asked, { projects, networks });
    if (link) {
      const target = link.project || project;
      if (target !== project) choose(target);
      setFilters((before) => ({ ...before, network: link.network, ...(link.compare ? { compare: link.compare, range: link.range } : {}) }));
      setItem(link.date ? { date: link.date, project: target } : null);
      setLinked(link.metric ? { metric: link.metric, at: Date.now() } : null);
      open(link.tab);
      if (link.link) setFollowed({ link: link.link, tab: link.tab });
      return;
    }
    const [target, id] = String(asked || "").split("/");
    if (!id || !projects.some((entry) => entry.id === target)) return;
    if (target !== project) choose(target);
    open("calendar");
    setItem({ id, project: target });
  };
  const ready = Boolean(projects);
  useEffect(() => { if (!ready) return undefined; opened.current(); return noyau.onItem(() => opened.current()); }, [ready]);
  const refresh = async () => {
    setAsking(true);
    setRefreshError("");
    try { await noyau.post("/refresh"); await load(); } catch (failure) { setRefreshError(failure.message); }
    // Only now: a service that keeps its last answer reads again after a refresh was asked.
    setRefreshed((before) => before + 1);
    setAsking(false);
  };

  if (startError) return <main className="page"><Banner action={<Button onClick={start}>Try again</Button>}>{startError}</Banner></main>;
  if (!projects) return <main className="page" aria-busy="true"><Skeleton width={220} height={32} /><Skeleton height={120} /></main>;
  if (!projects.length) return <main className="page"><Empty title="No project yet">Create a project in Noyau, then come back to follow its social accounts.</Empty></main>;
  return <main className="page">
    <header className="top">
      <div className="project"><span className="caption">Project</span><ProjectPicker projects={projects} value={project} onChange={choose} /></div>
      <Button icon="refresh" busy={asking || running} onClick={refresh}>Refresh</Button>
    </header>
    <Tabs value={tab} onChange={(next) => { setItem(null); open(next); }} />
    {refreshError && <Banner action={<Button busy={asking} onClick={refresh}>Try again</Button>}>{refreshError}</Banner>}
    {tab === "overview" && <Overview linked={linked} data={data} error={refreshError ? "" : error} busy={busy} filters={filters} refreshing={running} onRetry={() => load()} onOpen={open} onFilter={(change) => setFilters((before) => ({ ...before, ...change }))} />}
    {tab === "calendar" && <Calendar key={project} project={project} refreshed={refreshed} item={item?.project === project ? item : null} onOpen={open} />}
    {tab === "comments" && <Comments key={project} project={project} refreshed={refreshed} />}
    {tab === "preview" && <ProfilePreview key={project} project={project} refreshed={refreshed} onOpen={open} />}
    {tab === "brand" && <Brand key={project} project={project} refreshed={refreshed} />}
    {tab === "audit" && <Audit key={project} project={project} refreshed={refreshed} onOpen={open} />}
    {tab === "trends" && <Trends key={project} project={project} refreshed={refreshed} />}
    {tab === "accounts" && <Accounts key={project} project={project} refreshed={refreshed} networks={networks} sync={data?.sync} agents={data?.agents} fromAgents={data?.fromAgents} onChanged={() => load()} onOpen={open} />}
    {tab === "connections" && <Connections key={project} project={project} projects={projects} refreshed={refreshed} onChanged={() => load()} onOpen={open} />}
  </main>;
}

createRoot(document.getElementById("root")).render(<App />);
