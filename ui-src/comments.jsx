import { useCallback, useEffect, useState } from "react";
import { noyau, withQuery } from "./bridge.js";
import { copyText } from "./copy.js";
import { Banner, Button, Empty, Icon, Skeleton } from "./ui.jsx";
import "./comments.css";

const MODE_LABELS = {
  copy: "Copy + open",
  tap: "Tap to send",
  auto: "Automatic",
  browser: "Prepared in browser",
  browserAuto: "Auto in browser",
};

function modeBadge(mode) {
  const value = mode || "copy";
  if (value === "auto") return { label: "Automatic · sends alone", warn: true };
  if (value === "browserAuto") return { label: "Auto in browser · sends alone", warn: true };
  return { label: MODE_LABELS[value] || value, warn: false };
}

function isConsentError(failure) {
  if (!failure) return false;
  return failure.code === "consentInNoyau"
    || failure.code === "consentNotConfirmed"
    || failure.code === "riskNotConfirmed"
    || /confirm consent|confirm the risk warning|open useful comments in noyau/i.test(failure.message || "");
}

const STATUS_META = {
  sent: { label: "Sent", tone: "good" },
  skipped: { label: "Skipped", tone: "" },
  refused: { label: "Refused", tone: "warn" },
  rejected: { label: "Rejected", tone: "warn" },
  failed: { label: "Failed", tone: "warn" },
  unknown: { label: "Unknown", tone: "warn" },
  expired: { label: "Expired", tone: "" },
};

function formatDate(ms) {
  if (!ms) return "—";
  try {
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
  } catch { return new Date(ms).toISOString().slice(0, 16).replace("T", " "); }
}

function NetworkQuotaRow({ project, network, onUpdate, onResume }) {
  const [handle, setHandle] = useState(network.handle || "");
  const [isOn, setIsOn] = useState(Boolean(network.isOn));
  const [dailyMax, setDailyMax] = useState(String(network.dailyMax ?? 2));
  const [ownAnswersOn, setOwnAnswersOn] = useState(Boolean(network.ownAnswersOn));
  const [ownDailyMax, setOwnDailyMax] = useState(String(network.ownDailyMax ?? 20));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needsConsent, setNeedsConsent] = useState(false);

  useEffect(() => {
    setHandle(network.handle || "");
    setIsOn(Boolean(network.isOn));
    setDailyMax(String(network.dailyMax ?? 2));
    setOwnAnswersOn(Boolean(network.ownAnswersOn));
    setOwnDailyMax(String(network.ownDailyMax ?? 20));
  }, [network.handle, network.isOn, network.dailyMax, network.ownAnswersOn, network.ownDailyMax]);

  const dirty = handle.trim() !== (network.handle || "")
    || isOn !== Boolean(network.isOn)
    || Number(dailyMax) !== Number(network.dailyMax)
    || ownAnswersOn !== Boolean(network.ownAnswersOn)
    || (network.ownModes?.length > 0 && Number(ownDailyMax) !== Number(network.ownDailyMax ?? 20));

  const save = async () => {
    setError("");
    setNeedsConsent(false);
    const parsedMax = Number(dailyMax);
    const parsedOwn = Number(ownDailyMax);
    if ((isOn || ownAnswersOn) && !handle.trim()) return setError(`Enter the ${network.label} account handle first.`);
    if (isOn && (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > network.highestDailyMax)) {
      return setError(`Choose between 1 and ${network.highestDailyMax} comments/day.`);
    }
    const ownCeiling = network.ownHighestDailyMax || 50;
    if (ownAnswersOn && (!Number.isInteger(parsedOwn) || parsedOwn < 1 || parsedOwn > ownCeiling)) {
      return setError(`Choose between 1 and ${ownCeiling} own-post answers/day.`);
    }
    setBusy(true);
    try {
      await onUpdate(network.id, {
        isOn,
        handle: handle.trim(),
        ...(isOn ? { dailyMax: parsedMax } : {}),
        ...(network.ownModes?.length > 0 ? { ownAnswersOn, ownDailyMax: parsedOwn } : {}),
      });
    } catch (failure) {
      setError(failure.message);
      setNeedsConsent(isConsentError(failure));
    } finally {
      setBusy(false);
    }
  };

  const ownCeiling = network.ownHighestDailyMax || 50;
  const commentsMode = modeBadge(network.mode);
  const ownModeInfo = modeBadge(network.ownMode);
  return <div className="cmt-net-row" data-testid={`cmt-net-${network.id}`}>
    <div className="cmt-net-head">
      <div className="cmt-net-title">
        <span>{network.label}</span>
        {network.handle && <span className="cmt-net-handle">@{network.handle}</span>}
        {network.blocked && <span className="cmt-badge cmt-badge--warn">Paused</span>}
      </div>
      <div className="cmt-net-counts">
        <span>Others&apos; posts: <strong>{network.sentTodayComments ?? 0}/{network.dailyMax}</strong> today</span>
        {network.ownModes?.length > 0 && <span>Own posts: <strong>{network.sentTodayOwn ?? 0}/{network.ownDailyMax ?? 20}</strong> today</span>}
        {network.blocked && <Button size="sm" onClick={() => onResume(network.id)}>Resume</Button>}
      </div>
    </div>

    {(isOn || ownAnswersOn) && !network.handle && <div className="cmt-handle-row">
      <input type="text" placeholder={`@${network.label.toLowerCase()} handle`} aria-label={`${network.label} account`} value={handle} onChange={(e) => setHandle(e.target.value)} />
    </div>}

    <div className="cmt-net-controls">
      <div className="cmt-quota-box">
        <div className="cmt-quota-top">
          <label className="cmt-toggle-label">
            <input type="checkbox" checked={isOn} aria-label={`${network.label} comments on others' posts`} onChange={(e) => setIsOn(e.target.checked)} />
            <span>Comments on others&apos; posts</span>
          </label>
          <span className={`cmt-badge${commentsMode.warn ? " cmt-badge--warn" : ""}`} data-testid={`cmt-mode-${network.id}`}>{commentsMode.label}</span>
        </div>
        <div className="cmt-quota-input-row">
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={network.highestDailyMax}
            step={1}
            aria-label={`${network.label} daily comments quota`}
            value={dailyMax}
            onChange={(e) => setDailyMax(e.target.value)}
          />
          <span className="cmt-ceiling">/ day · max {network.highestDailyMax}</span>
        </div>
      </div>

      {network.ownModes?.length > 0 && <div className="cmt-quota-box">
        <div className="cmt-quota-top">
          <label className="cmt-toggle-label">
            <input type="checkbox" checked={ownAnswersOn} aria-label={`${network.label} answers under own posts`} onChange={(e) => setOwnAnswersOn(e.target.checked)} />
            <span>Answers under own posts</span>
          </label>
          <span className={`cmt-badge${ownModeInfo.warn ? " cmt-badge--warn" : ""}`} data-testid={`cmt-own-mode-${network.id}`}>{ownModeInfo.label}</span>
        </div>
        <div className="cmt-quota-input-row">
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={ownCeiling}
            step={1}
            aria-label={`${network.label} daily own-post answers quota`}
            value={ownDailyMax}
            onChange={(e) => setOwnDailyMax(e.target.value)}
          />
          <span className="cmt-ceiling">/ day · max {ownCeiling}</span>
        </div>
      </div>}

      {dirty && <div className="cmt-card-actions">
        <Button kind="primary" busy={busy} onClick={save}>Save</Button>
      </div>}
    </div>
    {error && (needsConsent ? (
      <div className="cmt-consent-notice" role="alert">
        <p className="field-error">{error}</p>
        <Button kind="secondary" onClick={() => noyau.openPlaybook("useful-comments", project)}>Open Useful comments in Noyau</Button>
      </div>
    ) : <p className="field-error" role="alert">{error}</p>)}
  </div>;
}

function QueueCard({ card, onEdit, onOpen, onSend, onSettle, onSkip }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(card.text);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { if (!editing) setDraft(card.text); }, [card.text, editing]);

  const run = async (work) => {
    setError("");
    setBusy(true);
    try { await work(); } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  };

  const handleOpenAndPublish = () => run(async () => {
    const ok = copyText(card.text);
    setCopied(ok);
    if (card.status === "ready") await onOpen(card.id);
    await noyau.open(card.url);
  });

  const isTapOrAuto = card.mode === "tap" || card.mode === "auto";
  const isWaitingOutcome = card.status === "opened" || card.status === "prepared";
  const isSending = card.status === "sending";

  return <article className="cmt-card" data-testid={`cmt-card-${card.id}`}>
    <div className="cmt-card-top">
      <div className="cmt-card-badges">
        <span className="cmt-badge cmt-badge--accent">{card.network}</span>
        {card.account && <span className="cmt-badge">@{card.account}</span>}
        <span className="cmt-badge">{MODE_LABELS[card.mode] || card.mode}</span>
        {card.kind === "ownAnswer" && <span className="cmt-badge cmt-badge--accent">Own post answer</span>}
        {card.needsPerson && <span className="cmt-badge cmt-badge--warn">Needs your review</span>}
        {isSending && <span className="cmt-badge cmt-badge--accent">Sending…</span>}
      </div>
      <span className="cmt-meta-line">{formatDate(card.createdAt)}</span>
    </div>

    <div>
      <button type="button" className="cmt-post-link" onClick={() => noyau.open(card.url)}>
        <span>{card.title || card.url}</span>
        <Icon name="external" size={14} />
      </button>
      <p className="cmt-meta-line">By {card.author}{card.reason ? ` · ${card.reason}` : ""}</p>
    </div>

    {card.incomingText && <p className="cmt-quote">Comment by {card.author}: &ldquo;{card.incomingText}&rdquo;</p>}
    {card.escalationReason && <p className="field-error">{card.escalationReason}</p>}
    {card.fallbackDetail && <p className="cmt-meta-line">{card.fallbackDetail}</p>}

    {editing ? (
      <div className="stack">
        <textarea className="cmt-textarea" aria-label="Edit comment text" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <div className="cmt-card-actions">
          <Button kind="primary" busy={busy} onClick={() => run(async () => { await onEdit(card.id, draft); setEditing(false); })}>Save text</Button>
          <Button kind="ghost" onClick={() => { setDraft(card.text); setEditing(false); setError(""); }}>Cancel</Button>
        </div>
      </div>
    ) : (
      <p className="cmt-text">{card.text}</p>
    )}

    {!editing && (isSending ? (
      <p className="cmt-meta-line" role="status">Sending… Waiting for confirmation from Noyau.</p>
    ) : (
      <div className="cmt-card-actions">
        {isWaitingOutcome ? (
          <>
            <Button kind="primary" busy={busy} onClick={() => run(() => onSettle(card.id, "sent"))}>Sent</Button>
            <Button busy={busy} onClick={() => run(() => onSettle(card.id, "notSent"))}>Not sent</Button>
            <Button kind="danger" busy={busy} onClick={() => run(() => onSettle(card.id, "refused"))}>Site refused</Button>
            <Button kind="ghost" icon="external" onClick={() => noyau.open(card.url)}>Open post</Button>
          </>
        ) : (
          <>
            {isTapOrAuto ? (
              <Button kind="primary" busy={busy} disabled={Boolean(card.wait)} onClick={() => run(() => onSend(card.id))}>Send</Button>
            ) : (
              <Button kind="primary" icon="copy" busy={busy} disabled={Boolean(card.wait)} onClick={handleOpenAndPublish}>
                {copied ? "Copied — open post" : "Open and publish"}
              </Button>
            )}
            <Button icon="edit" onClick={() => setEditing(true)}>Edit</Button>
            <Button kind="ghost" busy={busy} onClick={() => run(() => onSkip(card.id))}>Skip</Button>
          </>
        )}
      </div>
    ))}

    {card.wait && <p className="cmt-meta-line">Waiting ({card.wait.code}){card.wait.until ? ` until ${formatDate(card.wait.until)}` : ""}.</p>}
    {error && <p className="field-error" role="alert">{error}</p>}
  </article>;
}

export function Comments({ project, refreshed }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(true);
  const [pauseBusy, setPauseBusy] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [networkFilter, setNetworkFilter] = useState("all");

  const load = useCallback(async () => {
    if (!project) return;
    setBusy(true);
    setError("");
    try {
      setData(await noyau.get(withQuery("/comments", { project })));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }, [project]);

  useEffect(() => { load(); }, [load, refreshed]);

  const apply = async (work) => {
    setError("");
    const next = await work();
    setData(next);
    return next;
  };

  if (busy && !data) return <section className="stack" aria-busy="true"><Skeleton height={72} /><Skeleton height={160} /></section>;
  if (error && !data) return <Banner action={<Button onClick={load}>Try again</Button>}>{error}</Banner>;
  if (!data) return null;
  if (data.available === false) return <Empty title="Comments require a newer Noyau">{data.reason}</Empty>;

  const networks = data.networks || [];
  const queue = data.queue || [];
  const history = data.log || [];
  const logTotal = Math.max(Number(data.logTotal || 0), history.length);
  const hasMoreHistory = history.length < logTotal;
  const filteredNetworks = networkFilter === "all" ? networks : networks.filter((n) => n.id === networkFilter);
  const filteredQueue = networkFilter === "all" ? queue : queue.filter((c) => c.network === networkFilter);
  const filteredHistory = networkFilter === "all" ? history : history.filter((c) => c.network === networkFilter);
  const totalSentToday = networks.reduce((sum, n) => sum + (n.sentTodayComments || 0) + (n.sentTodayOwn || 0), 0);
  const isPaused = data.runStatus === "paused";
  const hasRun = data.runStatus === "active" || data.runStatus === "paused";

  const loadMoreHistory = async () => {
    setLoadingMore(true);
    setError("");
    try {
      const page = await noyau.get(withQuery("/comments/log", { project, offset: history.length, limit: 100 }));
      setData((current) => {
        if (!current) return current;
        const existing = current.log || [];
        const seen = new Set(existing.map((item) => item.id));
        const added = (page?.items || []).filter((item) => !seen.has(item.id));
        return {
          ...current,
          log: [...existing, ...added],
          logTotal: Math.max(Number(page?.total ?? current.logTotal ?? 0), existing.length + added.length),
        };
      });
    } catch (failure) {
      setError(failure.message);
    } finally {
      setLoadingMore(false);
    }
  };

  const togglePause = async () => {
    setPauseBusy(true);
    try { await apply(() => noyau.post("/comments/pause", { project, paused: !isPaused })); }
    catch (failure) { setError(failure.message); }
    finally { setPauseBusy(false); }
  };

  return <section className="stack" data-testid="social-comments-tab">
    {error && <Banner action={<Button onClick={load}>Reload</Button>}>{error}</Banner>}

    <div className="panel">
      <div className="cmt-header">
        <div className="cmt-header-main">
          <h2>Comments &amp; replies</h2>
          <div className="cmt-header-meta">
            <span className={`cmt-status-pill ${data.runStatus === "active" ? "cmt-status-pill--active" : isPaused ? "cmt-status-pill--paused" : ""}`}>
              {data.runStatus === "active" ? "Active" : isPaused ? "Paused" : "Playbook not started"}
            </span>
            <span>{queue.length} waiting</span>
            <span>{totalSentToday} sent today</span>
            <span>{logTotal} in history</span>
          </div>
        </div>
        <div className="actions">
          {hasRun && (
            <Button kind={isPaused ? "primary" : "secondary"} busy={pauseBusy} onClick={togglePause} data-testid="cmt-pause-btn">
              {isPaused ? "Resume comments" : "Pause comments"}
            </Button>
          )}
        </div>
      </div>

      <div className="panel-body">
        <div className="chips" role="group" aria-label="Filter by network">
          <button type="button" className="chip" aria-pressed={networkFilter === "all"} onClick={() => setNetworkFilter("all")}>
            All ({queue.length})
          </button>
          {networks.map((net) => {
            const count = queue.filter((c) => c.network === net.id).length;
            return <button key={net.id} type="button" className="chip" aria-pressed={networkFilter === net.id} onClick={() => setNetworkFilter(net.id)}>
              {net.label}{count > 0 ? ` (${count})` : ""}
            </button>;
          })}
        </div>
      </div>
    </div>

    <div className="stack">
      <div className="section-head">
        <div>
          <h2>Waiting queue ({filteredQueue.length})</h2>
          <p>Review, edit, send, open and publish, or skip comments prepared for your project.</p>
        </div>
      </div>
      {filteredQueue.length === 0 ? (
        <Empty title="No comments waiting">Comments and own-post answers waiting for action will appear here.</Empty>
      ) : (
        <div className="cmt-queue">
          {filteredQueue.map((card) => (
            <QueueCard
              key={card.id}
              card={card}
              onEdit={(id, text) => apply(() => noyau.patch(`/comments/cards/${encodeURIComponent(id)}`, { project, text }))}
              onOpen={(id) => apply(() => noyau.post(`/comments/cards/${encodeURIComponent(id)}/open`, { project }))}
              onSend={(id) => apply(() => noyau.post(`/comments/cards/${encodeURIComponent(id)}/send`, { project }))}
              onSettle={(id, outcome) => apply(() => noyau.post(`/comments/cards/${encodeURIComponent(id)}/outcome`, { project, outcome }))}
              onSkip={(id) => apply(() => noyau.post(`/comments/cards/${encodeURIComponent(id)}/skip`, { project }))}
            />
          ))}
        </div>
      )}
    </div>

    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>History ({networkFilter === "all" ? logTotal : filteredHistory.length})</h2>
          <p>Everything commented or answered across all networks, with mode, status and sender.</p>
        </div>
      </div>
      {filteredHistory.length === 0 ? (
        <div className="panel-body"><p className="note">No settled comments yet.</p></div>
      ) : (
        <>
          <div className="cmt-history-wrap">
            <table className="cmt-history-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Network</th>
                  <th>Account</th>
                  <th>Post</th>
                  <th>Text</th>
                  <th>Mode</th>
                  <th>Status</th>
                  <th>Who</th>
                </tr>
              </thead>
              <tbody>
                {filteredHistory.map((item) => {
                  const st = STATUS_META[item.status] || { label: item.status, tone: "" };
                  return <tr key={item.id}>
                    <td>{formatDate(item.decidedAt || item.createdAt)}</td>
                    <td>{item.network}{item.kind === "ownAnswer" ? " (own)" : ""}</td>
                    <td>{item.account ? `@${item.account}` : "—"}</td>
                    <td className="cmt-history-post">
                      <button type="button" className="cmt-post-link" onClick={() => noyau.open(item.commentUrl || item.url)}>
                        <span>{item.title || item.url}</span>
                      </button>
                    </td>
                    <td className="cmt-history-text">{item.text}</td>
                    <td>{MODE_LABELS[item.mode] || item.mode}</td>
                    <td><span className={`cmt-badge${st.tone ? ` cmt-badge--${st.tone}` : ""}`}>{st.label}</span></td>
                    <td>{item.decidedBy || "—"}</td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
          <div className="cmt-history-cards">
            {filteredHistory.map((item) => {
              const st = STATUS_META[item.status] || { label: item.status, tone: "" };
              return <div key={item.id} className="cmt-history-item">
                <div className="cmt-card-top">
                  <div className="cmt-card-badges">
                    <span className="cmt-badge">{item.network}</span>
                    {item.account && <span className="cmt-badge">@{item.account}</span>}
                    <span className={`cmt-badge${st.tone ? ` cmt-badge--${st.tone}` : ""}`}>{st.label}</span>
                  </div>
                  <span className="cmt-meta-line">{formatDate(item.decidedAt || item.createdAt)}</span>
                </div>
                <button type="button" className="cmt-post-link" onClick={() => noyau.open(item.commentUrl || item.url)}>
                  <span>{item.title || item.url}</span>
                </button>
                <p className="cmt-meta-line">{item.text}</p>
                <p className="cmt-meta-line">{MODE_LABELS[item.mode] || item.mode} · {item.decidedBy || "—"}</p>
              </div>;
            })}
          </div>
          {hasMoreHistory && (
            <div className="cmt-history-footer">
              <span>Showing {history.length} of {logTotal} entries</span>
              <Button kind="secondary" busy={loadingMore} onClick={loadMoreHistory}>Load more</Button>
            </div>
          )}
        </>
      )}
    </div>

    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>Daily quotas &amp; switches</h2>
          <p>Turn each network on or off and adjust daily limits (bounded by Noyau&apos;s server ceilings).</p>
        </div>
      </div>
      <div className="cmt-quotas">
        {filteredNetworks.map((net) => (
          <NetworkQuotaRow
            key={net.id}
            project={project}
            network={net}
            onUpdate={(id, body) => apply(() => noyau.put(`/comments/networks/${encodeURIComponent(id)}`, { project, ...body }))}
            onResume={(id) => apply(() => noyau.post(`/comments/networks/${encodeURIComponent(id)}/resume`, { project }))}
          />
        ))}
      </div>
    </div>
  </section>;
}
