// One button per figure the data has: the page sorts and draws by the one pressed.
export function MetricPicker({ options, value, onChange, label = "Metric" }) {
  return <div className="chips chips--wrap metric-picker" role="group" aria-label={label}>
    {options.map(([id, text]) => <button key={id} type="button" className="chip" aria-pressed={value === id} onClick={() => onChange(id)}>{text}</button>)}
  </div>;
}
