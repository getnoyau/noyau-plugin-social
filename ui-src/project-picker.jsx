// The project of the page, with each project's logo as Noyau shows it, or its initial when it has none.
import { useEffect, useId, useRef, useState } from "react";

export const ProjectMark = ({ project, size = 20 }) => (project?.logo
  ? <span className="project-mark" style={{ width: size, height: size }}><img src={project.logo} alt="" decoding="sync" /></span>
  : <span className="project-mark project-mark--initial" style={{ width: size, height: size, fontSize: Math.round(size * 0.5) }} data-initial={(String(project?.name || "").trim()[0] || "P").toUpperCase()} aria-hidden="true" />);

// A select-only combobox: a native select cannot show images.
export function ProjectPicker({ projects, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef(null);
  const list = useRef(null);
  const id = useId();
  const chosen = projects.find((project) => project.id === value) || projects[0];
  const show = () => { setActive(Math.max(0, projects.indexOf(chosen))); setOpen(true); };
  const pick = (index) => { setOpen(false); box.current.querySelector("button").focus(); if (projects[index].id !== value) onChange(projects[index].id); };
  useEffect(() => {
    if (!open) return undefined;
    const away = (event) => { if (!box.current.contains(event.target)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  // Scrolls the list only: scrollIntoView would also move the page under the pointer.
  useEffect(() => {
    const item = open && list.current.children[active];
    if (!item) return;
    const { scrollTop, clientHeight } = list.current;
    if (item.offsetTop < scrollTop) list.current.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > scrollTop + clientHeight) list.current.scrollTop = item.offsetTop + item.offsetHeight - clientHeight;
  }, [open, active]);
  const keys = (event) => {
    const last = projects.length - 1;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!open) {
      if (step || event.key === "Enter" || event.key === " ") { event.preventDefault(); show(); }
      return;
    }
    if (step) setActive((before) => Math.min(last, Math.max(0, before + step)));
    else if (event.key === "Home") setActive(0);
    else if (event.key === "End") setActive(last);
    else if (event.key === "Enter" || event.key === " ") pick(active);
    else if (event.key === "Escape" || event.key === "Tab") { setOpen(false); if (event.key === "Tab") return; }
    else {
      const next = projects.findIndex((project, index) => index > active && project.name.toLowerCase().startsWith(event.key.toLowerCase()));
      const first = next >= 0 ? next : projects.findIndex((project) => project.name.toLowerCase().startsWith(event.key.toLowerCase()));
      if (event.key.length === 1 && first >= 0) setActive(first);
      return;
    }
    event.preventDefault();
  };
  return <div className="project-picker" ref={box}>
    <button type="button" className="project-picker-button" role="combobox" aria-label="Project" aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={open ? `${id}-${active}` : undefined} onClick={() => (open ? setOpen(false) : show())} onKeyDown={keys}>
      <ProjectMark project={chosen} /><span className="project-picker-name">{chosen.name}</span>
    </button>
    {open && <ul className="project-picker-list" id={`${id}-list`} role="listbox" aria-label="Projects" ref={list}>
      {projects.map((project, index) => <li key={project.id} id={`${id}-${index}`} role="option" aria-selected={project.id === chosen.id} data-active={index === active || undefined} onPointerMove={() => setActive(index)} onClick={() => pick(index)}>
        <ProjectMark project={project} /><span className="project-picker-name">{project.name}</span>
      </li>)}
    </ul>}
  </div>;
}
