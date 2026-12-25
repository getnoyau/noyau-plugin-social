// Date and time of a post. The browser's own pickers do not follow Noyau's theme, so the month opens inside the form.
import { useEffect, useRef, useState } from "react";
import { addDays, dateOf, dayKey, daysOf, longDay, move, shortDay, tileDay, titleOf, weekday } from "./dates.js";
import { Button, Field, Icon } from "./ui.jsx";

const two = (value) => String(value).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, hour) => two(hour));
const MINUTES = Array.from({ length: 12 }, (_, index) => two(index * 5));
const STEPS = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

function Month({ value, onPick, onClose }) {
  const today = dayKey(new Date());
  const [active, setActive] = useState(value >= today ? value : today);
  const grid = useRef(null);
  const focus = useRef(true);
  const days = daysOf("month", active);
  useEffect(() => { if (focus.current) grid.current.querySelector(`[data-day="${active}"]`)?.focus(); focus.current = false; }, [active]);
  const go = (day, focused = false) => { focus.current = focused; setActive(day < today ? today : day); };
  const keys = (event) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); return; }
    if (!STEPS[event.key] || !event.target.dataset.day) return;
    event.preventDefault();
    go(dayKey(addDays(dateOf(active), STEPS[event.key])), true);
  };
  return <div className="month-picker" role="group" aria-label="Choose a date" onKeyDown={keys}>
    <header><strong aria-live="polite">{titleOf("month", active, days)}</strong><Button kind="ghost" icon="left" label="Previous month" disabled={active.slice(0, 7) <= today.slice(0, 7)} onClick={() => go(move("month", active, -1))} /><Button kind="ghost" icon="right" label="Next month" onClick={() => go(move("month", active, 1))} /></header>
    <div className="picker-days" ref={grid}>
      {days.slice(0, 7).map((day) => <span key={day} aria-hidden="true">{weekday(day).slice(0, 2)}</span>)}
      {days.map((day) => <button key={day} type="button" data-day={day} aria-label={longDay(day)} aria-pressed={day === value} data-today={day === today || undefined} data-outside={day.slice(0, 7) !== active.slice(0, 7) || undefined} disabled={day < today} tabIndex={day === active ? 0 : -1} onClick={() => onPick(day)}>{dateOf(day).getDate()}</button>)}
    </div>
    {value && <footer><Button kind="ghost" onClick={() => onPick("")}>Remove the date</Button></footer>}
  </div>;
}

export function DateTime({ date, time, error, note, onChange }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  const [hour, minute] = time.split(":");
  const close = () => { setOpen(false); trigger.current.focus(); };
  const minutes = MINUTES.includes(minute) ? MINUTES : [...MINUTES, minute].sort();
  return <div className="field">
    <div className="form-pair">
      <Field label="Date" error={error} hint={Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, " ")}>{(props) => <button {...props} ref={trigger} type="button" className="picker" aria-label={`Date: ${date ? longDay(date) : "none"}`} aria-expanded={open} onClick={() => setOpen(!open)}><span>{date ? (date.slice(0, 4) === dayKey(new Date()).slice(0, 4) ? tileDay(date) : shortDay(date)) : "No date"}</span><Icon name="calendar" /></button>}</Field>
      <div className="field" role="group" aria-label="Time">
        <span className="field-label">Time</span>
        <div className="time">
          <select aria-label="Hour" value={hour} disabled={!date} onChange={(event) => onChange({ time: `${event.target.value}:${minute}` })}>{HOURS.map((value) => <option key={value}>{value}</option>)}</select>
          <span aria-hidden="true">:</span>
          <select aria-label="Minute" value={minute} disabled={!date} onChange={(event) => onChange({ time: `${hour}:${event.target.value}` })}>{minutes.map((value) => <option key={value}>{value}</option>)}</select>
        </div>
      </div>
    </div>
    {note && <p className="field-hint">{note}</p>}
    {open && <Month value={date} onClose={close} onPick={(day) => { onChange({ date: day }); close(); }} />}
  </div>;
}
