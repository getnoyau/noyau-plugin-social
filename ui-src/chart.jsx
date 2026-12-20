// Line chart of one measure: hairline grid, 2 px line, crosshair and tooltip by pointer or arrow keys.
import { useEffect, useRef, useState } from "react";
import { shortDate } from "./format.js";

const HEIGHT = 168;
const PAD = { top: 12, right: 12, bottom: 24, left: 46 };

// Round steps (1, 2, 2.5, 5 × 10ⁿ) covering the values.
function scale(min, max, fromZero) {
  let low = fromZero ? 0 : min;
  let high = max;
  if (low === high) { const margin = Math.abs(high) * 0.05 || 1; low = fromZero ? 0 : Math.max(0, low - margin); high += margin; }
  const raw = (high - low) / 3;
  const unit = 10 ** Math.floor(Math.log10(raw));
  const step = unit * [1, 2, 2.5, 5, 10].find((factor) => factor * unit >= raw);
  const start = Math.floor(low / step) * step;
  const ticks = [];
  for (let value = start; ; value += step) { ticks.push(value); if (value >= high - step * 1e-6) break; }
  return ticks;
}

export function LineChart({ points, measure, label, formatAxis, formatValue, fromZero = false, whole = false, note }) {
  const box = useRef(null);
  const fill = `fill-${measure}`;
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const known = points.map((point, index) => ({ index, value: point[measure] })).filter(({ value }) => value !== null);
  if (!known.length) return <div ref={box} className="chart chart--empty"><p>No data yet for this period.</p></div>;
  const values = known.map(({ value }) => value);
  const ticks = scale(Math.min(...values), Math.max(...values), fromZero).filter((value) => !whole || Number.isInteger(value));
  const [low, high] = [ticks[0], ticks.at(-1)];
  const inner = Math.max(0, width - PAD.left - PAD.right);
  const x = (index) => PAD.left + (points.length > 1 ? (index / (points.length - 1)) * inner : inner / 2);
  const y = (value) => PAD.top + (1 - (value - low) / (high - low || 1)) * (HEIGHT - PAD.top - PAD.bottom);
  const line = known.map(({ index, value }, order) => `${order ? "L" : "M"}${x(index).toFixed(1)} ${y(value).toFixed(1)}`).join("");
  const base = y(low);
  const steps = Math.min(points.length - 1, inner > 420 ? 4 : 2);
  const dates = steps > 0 ? Array.from({ length: steps + 1 }, (_, index) => Math.round((index / steps) * (points.length - 1))) : [0];
  const nearest = (index) => known.reduce((best, item) => (Math.abs(item.index - index) < Math.abs(best.index - index) ? item : best));
  const active = hover === null ? null : nearest(hover);
  const point = (event) => setHover(((event.clientX - box.current.getBoundingClientRect().left - PAD.left) / (inner || 1)) * (points.length - 1));
  const keys = (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (event.key === "Escape") setHover(null);
    if (!step) return;
    event.preventDefault();
    const at = known.indexOf(active || known.at(-1));
    setHover(known[Math.min(known.length - 1, Math.max(0, active ? at + step : at))].index);
  };
  const last = known.at(-1);
  const summary = `${label}: from ${formatValue(values[0])} on ${shortDate(points[known[0].index].date)} to ${formatValue(last.value)} on ${shortDate(points[last.index].date)}`;

  return <div ref={box} className="chart">
    {width > 0 && <svg width={width} height={HEIGHT} role="img" aria-label={summary} tabIndex={0} onPointerMove={point} onPointerDown={point} onPointerLeave={() => setHover(null)} onKeyDown={keys} onBlur={() => setHover(null)}>
      <defs><linearGradient id={fill} x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="chart-fill-top" /><stop offset="1" className="chart-fill-end" /></linearGradient></defs>
      {ticks.map((value) => <g key={value}><line className="chart-grid" x1={PAD.left} x2={width - PAD.right} y1={y(value)} y2={y(value)} /><text className="chart-label" x={PAD.left - 8} y={y(value) + 4} textAnchor="end">{formatAxis(value, ticks[1] - ticks[0] || 1)}</text></g>)}
      {dates.map((index, order) => <text key={index} className="chart-label" x={x(index)} y={HEIGHT - 6} textAnchor={dates.length === 1 ? "middle" : order === 0 ? "start" : order === dates.length - 1 ? "end" : "middle"}>{shortDate(points[index].date)}</text>)}
      {known.length > 1 && <path d={`${line}L${x(last.index).toFixed(1)} ${base}L${x(known[0].index).toFixed(1)} ${base}Z`} fill={`url(#${fill})`} />}
      <path className="chart-line" d={line} />
      {active && <line className="chart-cross" x1={x(active.index)} x2={x(active.index)} y1={PAD.top} y2={base} />}
      {(active || known.length === 1) && <circle className="chart-dot" cx={x((active || last).index)} cy={y((active || last).value)} r="4" />}
    </svg>}
    {active && <div className="chart-tip" style={x(active.index) > width / 2 ? { right: width - x(active.index) + 10 } : { left: x(active.index) + 10 }}><strong>{formatValue(active.value)}</strong><span>{shortDate(points[active.index].date)}</span>{note?.(points[active.index]) && <span>{note(points[active.index])}</span>}</div>}
  </div>;
}
