import { useState } from "react";
import { useChoice } from "./kept.js";
import { AgentsNotice } from "./agents-notice.jsx";
import { noyau } from "./bridge.js";
import { LineChart } from "./chart.jsx";
import { ago, at, axisCount, axisPercent, count, followersChange, list, percent, plural, rateChange, shortDate, signed } from "./format.js";
import { NetworkFilter } from "./network-filter.jsx";
import { NetworkIcon } from "./network-icon.jsx";
import { Banner, Button, Delta, Empty, Icon, Segmented, Skeleton, TickBar } from "./ui.jsx";

const ROWS = 8;
const COMPARE = [{ value: 7, label: "vs 7 days" }, { value: 30, label: "vs 30 days" }];
const RANGES = [{ value: 7, label: "7 days" }, { value: 30, label: "30 days" }, { value: 90, label: "90 days" }];

function followersNote(delta) {
  if (!delta) return undefined;
  const missing = delta.of - delta.accounts;
  return `Compared with ${shortDate(delta.since)}${missing ? `. ${plural(missing, "account")} without an earlier figure not counted` : ""}`;
}
const rateNote = (delta) => (delta ? `Earlier rate computed from ${plural(delta.days, "day")} of figures` : undefined);

function Figure({ caption, value, children }) {
  return <div className="figure"><span className="caption">{caption}</span><strong className="figure-value">{value ?? "—"}</strong>{children}</div>;
}

function NetworkCard({ card, grouped }) {
  const handles = card.handles.map(at).join(", ");
  const several = card.accounts.length > 1;
  return <article className="card" data-network={card.network}>
    <header className="card-head"><NetworkIcon network={card.network} /><h3>{grouped ? card.label : handles}</h3>{grouped && <span className="card-handle" title={handles}>{several ? plural(card.handles.length, "account") : handles}</span>}</header>
    <div className="card-main">
      <span className="caption">Followers</span>
      <strong className="card-value">{card.followers === null ? "—" : `${card.approx ? "≈ " : ""}${count(card.followers)}`}</strong>
      <Delta change={card.followersDelta} format={followersChange} note={followersNote(card.followersDelta)} />
    </div>
    {several && <ul className="card-accounts" aria-label={`Accounts on ${card.label}`}>{card.accounts.map(({ id, handle, followers, approx }) => <li key={id}><span title={at(handle)}>{at(handle)}</span><strong>{followers === null ? "—" : `${approx ? "≈ " : ""}${count(followers)}`}</strong></li>)}</ul>}
    <div className="card-share"><TickBar share={card.share || 0} /><p className="caption">{card.share === null ? "No share yet" : `${percent(card.share, 0)} of followers`}</p></div>
    <dl className="card-rate"><dt className="caption">Engagement</dt><dd>{card.engagement === null ? "—" : percent(card.engagement)}</dd><dd>{card.engagementDelta ? <Delta change={card.engagementDelta} format={rateChange} note={rateNote(card.engagementDelta)} /> : null}</dd></dl>
    <footer className="strip" title={card.errors[0] || card.note || undefined}>{card.errors.length ? <span className="strip-error">{card.errors[0]}</span> : <span>{card.updatedAt ? `${card.source} · ${ago(card.updatedAt)}` : card.note || "Not read yet"}</span>}</footer>
  </article>;
}

function History({ data }) {
  const [all, setAll] = useState(false);
  const rows = data.series.map((point, index) => ({ ...point, change: index && point.followers !== null && data.series[index - 1].followers !== null ? point.followers - data.series[index - 1].followers : null })).reverse();
  const save = () => noyau.download(["date,followers,engagement_rate,interactions_7_days", ...data.series.map((point) => [point.date, point.followers ?? "", point.engagement === null ? "" : point.engagement.toFixed(4), point.interactions ?? ""].join(","))].join("\n"), `social-${data.today}.csv`, "text/csv");
  return <section className="panel">
    <header className="panel-head"><h2>Daily history</h2></header>
    <div className="table-wrap"><table>
      <thead><tr><th>Date</th><th>Followers</th><th>Change</th><th>Engagement</th><th className="wide">Interactions, 7 days</th></tr></thead>
      <tbody>{(all ? rows : rows.slice(0, ROWS)).map((row) => <tr key={row.date}>
        <td>{shortDate(row.date)}</td><td>{row.followers === null ? "—" : count(row.followers)}</td>
        <td>{row.change === null ? "—" : <span className={row.change > 0 ? "up" : row.change < 0 ? "down" : ""}>{row.change ? signed(count(Math.abs(row.change)), row.change) : "0"}</span>}</td>
        <td>{row.engagement === null ? "—" : percent(row.engagement)}</td><td className="wide">{row.interactions === null ? "—" : count(row.interactions)}</td>
      </tr>)}</tbody>
    </table></div>
    <footer className="strip strip--actions">
      {rows.length > ROWS && <Button kind="ghost" onClick={() => setAll(!all)}>{all ? "Show less" : `Show all ${rows.length} days`}</Button>}
      <Button kind="ghost" icon="download" onClick={save}>Export CSV</Button>
    </footer>
  </section>;
}

// Columns of the accounts table: only those that at least one account has are shown.
const FIGURES = [
  ["followers", "Followers"], ["change", "Change"], ["posts", "Posts"], ["views", "Views"], ["reach", "Reach"],
  ["likes", "Likes"], ["comments", "Comments"], ["shares", "Shares"], ["saves", "Saves"], ["engagement", "Engagement"],
];
const valueText = (row, name) => (name === "engagement" ? percent(row[name]) : name === "change" ? signed(count(Math.abs(row[name])), row[name]) : `${name === "followers" && row.approx ? "≈ " : ""}${count(row[name])}`);
const sum = (rows, name) => { const values = rows.map((row) => row[name]).filter((value) => value !== null); return values.length ? values.reduce((total, value) => total + value, 0) : null; };

function AccountFigures({ rows, range }) {
  const columns = FIGURES.filter(([name]) => rows.some((row) => row[name] !== null));
  const [wanted, setSort] = useChoice("overview/sort", "followers");
  const [reversed, setReversed] = useChoice("overview/reversed", false);
  const sort = columns.some(([name]) => name === wanted) ? wanted : columns[0]?.[0];
  // An account without this figure is neither first nor last of the ones that have it: it stays at the end.
  const sorted = [...rows].sort((a, b) => (a[sort] === null) - (b[sort] === null) || (b[sort] - a[sort]) * (reversed ? -1 : 1));
  const choose = (name) => { if (name === sort) setReversed(!reversed); else { setSort(name); setReversed(false); } };
  if (!columns.length) return null;
  return <section className="panel" aria-label="Accounts">
    <header className="panel-head"><div><h2>Accounts, last {range} days</h2><p>Sums of the days each source gave. A figure a source does not give is left empty, never counted as 0.</p></div></header>
    <div className="table-wrap"><table className="figures-table">
      <thead><tr><th scope="col">Account</th>{columns.map(([name, label]) => <th key={name} scope="col" aria-sort={name === sort ? (reversed ? "ascending" : "descending") : "none"}><button type="button" className="sort-head" onClick={() => choose(name)}>{label}{name === sort && <Icon name={reversed ? "up" : "down"} size={12} />}</button></th>)}</tr></thead>
      <tbody>{sorted.map((row) => {
        const lack = columns.filter(([name]) => row[name] === null && name !== "change").map(([, label]) => label.toLowerCase());
        const from = row.sources.length ? row.sources.join(" and ") : "No source yet";
        return <tr key={row.id}>
          <th scope="row"><span className="figures-account"><NetworkIcon network={row.network} size={16} /><span><strong>{at(row.handle)}</strong>{(() => { const said = lack.length && row.sources.length ? `${from} · not given: ${list(lack)}` : from; return <span title={said}>{said}</span>; })()}</span></span></th>
          {columns.map(([name]) => <td key={name}>{row[name] === null ? <span className="none" title={name === "change" ? "No earlier figure" : `Not given by ${from}`}>—</span> : <span className={name === "change" ? (row[name] > 0 ? "up" : row[name] < 0 ? "down" : "") : undefined}>{valueText(row, name)}</span>}</td>)}
        </tr>;
      })}</tbody>
      {rows.length > 1 && <tfoot><tr><th scope="row">Total</th>{columns.map(([name]) => { const total = name === "engagement" ? null : sum(rows, name); return <td key={name}>{total === null ? "" : valueText({ [name]: total }, name)}</td>; })}</tr></tfoot>}
    </table></div>
  </section>;
}

// "19 Dec: @atlas_news (Telegram) and @atlas_fr (Telegram)", one entry per first day.
function Starts({ starts }) {
  const days = [...new Set(starts.map(({ date }) => date))];
  return <p className="note chart-note">Measured since {days.map((date) => `${shortDate(date)}: ${list(starts.filter((item) => item.date === date).map(({ handle, label }) => `${at(handle)} (${label})`))}`).join("; ")}. The days before use the first count, so the line only moves when an audience does.</p>;
}

function Loading() {
  return <div className="stack" aria-busy="true" aria-label="Reading figures">
    <div className="panel figures">{[0, 1, 2].map((index) => <div key={index} className="figure"><Skeleton width="50%" height={12} /><Skeleton width="70%" height={32} /><Skeleton width="40%" /></div>)}</div>
    <div className="cards" data-columns="3">{[0, 1, 2].map((index) => <div key={index} className="card card--loading"><Skeleton width="50%" /><Skeleton width="70%" height={28} /><Skeleton /><Skeleton width="60%" /></div>)}</div>
  </div>;
}

// Columns that never leave one card alone on the last row.
const columnsFor = (cards) => ({ 1: 1, 2: 2, 3: 3, 4: 4, 5: 3, 6: 3, 7: 4, 8: 4 })[cards] || (cards % 3 === 1 ? 4 : 3);

export function Overview({ data, error, filters, onFilter, onRetry, onOpen, busy, refreshing }) {
  if (!data) return error ? <Banner action={<Button busy={busy} onClick={onRetry}>Try again</Button>}>{error}</Banner> : <Loading />;
  const failed = (error || data.sync.error) && <Banner action={error ? <Button busy={busy} onClick={onRetry}>Try again</Button> : null}>{error || data.sync.error}</Banner>;
  if (!data.accounts) return <>{error && failed}<Empty title="No data yet" action={<Button kind="primary" onClick={() => onOpen("accounts")}>Add accounts</Button>}>Add this project's social accounts to follow their audience here.</Empty></>;
  if (!data.hasData) {
    if (refreshing) return <><p className="note" role="status">Reading the first figures. This takes up to a minute.</p><Loading /></>;
    return <>
      {failed}
      <AgentsNotice agents={data.agents} added={data.fromAgents} />
      {data.connected
        ? <Empty title="No data yet" action={<Button kind="primary" onClick={() => onOpen("accounts")}>Review accounts</Button>}>None of this project's accounts could be read. Link each one to its account in a connected service.</Empty>
        : <Empty title="No data yet" action={<Button kind="primary" onClick={() => onOpen("connections")}>Connect a service</Button>}>Connect a service to read followers and engagement of this project's accounts every day.</Empty>}
    </>;
  }
  const { total, cards } = data;
  const covered = (point) => (point.accounts < data.series.at(-1).accounts ? `${point.accounts} of ${plural(data.series.at(-1).accounts, "account")} measured by then` : null);
  const one = data.choices.find(({ id }) => id === data.network);
  const scope = one ? `${at(one.handle)} on ${one.label}` : data.network ? data.networks.find(({ id }) => id === data.network).label : "All networks";
  return <div className="stack">
    {failed}
    <AgentsNotice agents={data.agents} added={data.fromAgents} />
    <div className="toolbar">
      <NetworkFilter networks={data.networks} accounts={data.choices} value={data.network} onChange={(network) => onFilter({ network })} />
      <Segmented label="Compare with" options={COMPARE} value={filters.compare} onChange={(compare) => onFilter({ compare })} />
    </div>
    <section className="panel" aria-label={`${scope}, totals`}>
      <div className="figures">
        <Figure caption="Total followers" value={total.followers === null ? null : `${total.approx ? "≈ " : ""}${count(total.followers)}`}><Delta change={total.followersDelta} format={followersChange} note={followersNote(total.followersDelta)} /></Figure>
        <Figure caption="Engagement rate" value={total.engagement === null ? null : percent(total.engagement)}><Delta change={total.engagementDelta} format={rateChange} note={rateNote(total.engagementDelta)} /></Figure>
        <Figure caption="Interactions" value={total.interactions === null ? null : count(total.interactions)}><span className="delta delta--none" title="Likes, comments, shares and saves">Last 7 days</span></Figure>
      </div>
      <footer className="strip"><span>{scope}</span><span>{refreshing ? "Updating…" : data.sync.finishedAt ? `Updated ${ago(data.sync.finishedAt)}` : ""}</span></footer>
    </section>
    <div className="cards" data-columns={columnsFor(cards.length)}>{cards.map((card) => <NetworkCard key={card.id} card={card} grouped={!data.network} />)}</div>
    <div className="section-head"><h2>Trend</h2><Segmented label="Period" options={RANGES} value={filters.range} onChange={(range) => onFilter({ range })} /></div>
    <div className="charts">
      <section className="panel chart-panel"><h3 className="caption">Followers, last {data.range} days</h3><LineChart points={data.series} measure="followers" label="Followers" whole formatAxis={axisCount} formatValue={(value) => `${count(value)} followers`} note={covered} />{data.starts.length > 0 && <Starts starts={data.starts} />}</section>
      <section className="panel chart-panel"><h3 className="caption">Engagement rate, last {data.range} days</h3><LineChart points={data.series} measure="engagement" label="Engagement rate" fromZero formatAxis={axisPercent} formatValue={(value) => percent(value)} note={() => "over 7 days"} /></section>
    </div>
    {data.rows && <AccountFigures rows={data.rows} range={data.range} />}
    <History key={`${data.network}-${data.range}`} data={data} />
  </div>;
}
