import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { noyau, withQuery } from "./bridge.js";
import { copyText } from "./copy.js";
import { Banner, Button, Empty, Icon, Skeleton } from "./ui.jsx";
import "./comments.css";

const OTHER_ACCOUNT = "__other__";
// Social's Accounts tab does not hold these: their account is typed on the row itself.
const TYPED_ONLY = new Set(["reddit"]);
const handleExample = (network) => (network.id === "reddit" ? "u/username" : `@${network.label.toLowerCase()} handle`);

const cleanHandle = (networkId, value) => {
  let text = String(value || "").trim().replace(/^@/, "");
  if (networkId === "reddit") text = text.replace(/^u\//i, "");
  return text;
};
const sameHandle = (networkId, a, b) => cleanHandle(networkId, a).toLowerCase() === cleanHandle(networkId, b).toLowerCase();
const formatHandle = (networkId, value) => {
  const clean = cleanHandle(networkId, value);
  if (!clean) return "";
  if (networkId === "reddit") return `u/${clean}`;
  return clean.includes("/") ? clean : `@${clean}`;
};
const SOURCE_LABELS = {
  api: "Connected API",
  social: "Social",
  folder: "Found in project files (not verified)",
  saved: "Saved",
};

function buildKnownAccounts(network, candidates) {
  const list = [];
  const push = (handle, source) => {
    const clean = cleanHandle(network.id, handle);
    if (!clean || list.some((item) => sameHandle(network.id, item.handle, clean))) return;
    list.push({ handle: clean, source });
  };
  for (const item of Array.isArray(candidates) ? candidates : []) {
    if (item?.handle) push(item.handle, item.source || "folder");
  }
  if (network.handle && !list.some((item) => sameHandle(network.id, item.handle, network.handle))) {
    list.unshift({ handle: cleanHandle(network.id, network.handle), source: "saved" });
  }
  return list;
}

// One choice in a list: the account of a network, or how it sends.
function Picker({ label, options, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef(null);
  const id = useId();
  const chosen = options.find((opt) => opt.value === value) || options[0];

  useEffect(() => {
    if (!open) return undefined;
    const away = (event) => { if (!box.current?.contains(event.target)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const show = () => { setActive(Math.max(0, options.findIndex((opt) => opt.value === value))); setOpen(true); };
  const pick = (index) => {
    setOpen(false);
    box.current?.querySelector("button")?.focus();
    const next = options[index];
    if (next && next.value !== value) onChange(next.value);
  };
  const onKey = (event) => {
    const last = options.length - 1;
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
    else return;
    event.preventDefault();
  };

  return <div className="cmt-account-picker" ref={box}>
    <button
      type="button"
      className="project-picker-button"
      role="combobox"
      aria-label={label}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={`${id}-list`}
      aria-activedescendant={open ? `${id}-${active}` : undefined}
      onClick={() => (open ? setOpen(false) : show())}
      onKeyDown={onKey}
    >
      <span className="cmt-account-picker-label">{chosen?.label || ""}</span>
    </button>
    {open && <ul className="project-picker-list" id={`${id}-list`} role="listbox" aria-label={label}>
      {options.map((opt, index) => (
        <li
          key={opt.value}
          id={`${id}-${index}`}
          role="option"
          aria-selected={opt.value === value}
          data-active={index === active || undefined}
          onPointerMove={() => setActive(index)}
          onClick={() => pick(index)}
        >
          <span className="cmt-account-picker-label">{opt.label}</span>
        </li>
      ))}
    </ul>}
  </div>;
}

const MODE_LABELS = {
  copy: "Copy + open",
  tap: "Tap to send",
  auto: "Automatic",
  browser: "Prepared in browser",
  browserAuto: "Auto in browser",
};
const SENDS_ALONE = new Set(["auto", "browserAuto"]);
// Modes a person allows in Noyau's own window: this page only asks for them.
const NEEDS_CONSENT = new Set(["auto", "browser", "browserAuto"]);
const USES_API = new Set(["tap", "auto"]);
const modeOptions = (modes) => modes.map((mode) => ({ value: mode, label: `${MODE_LABELS[mode] || mode}${SENDS_ALONE.has(mode) ? " · sends alone" : ""}` }));

const isDailyNumber = (value) => Number.isSafeInteger(Number(value)) && Number(value) >= 1;
function dailyNote(value, advice, mostBySpacing) {
  const count = Number(value);
  if (mostBySpacing && count > mostBySpacing) return `Noyau leaves 30 minutes between two comments: at most ${mostBySpacing} can go out in a day.`;
  return advice && count > advice ? `Above ${advice} a day, a new account can look like spam.` : "";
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

function ModeBox({ title, count, note, isOn, onToggle, toggleLabel, modeLabel, modes, mode, onMode, modeTestId, value, valueLabel, onValue }) {
  return <div className="cmt-quota-box">
    <div className="cmt-quota-top">
      <label className="cmt-toggle-label">
        <input type="checkbox" checked={isOn} aria-label={toggleLabel} onChange={(event) => onToggle(event.target.checked)} />
        <span>{title}</span>
      </label>
      <span className="cmt-ceiling">{count}</span>
    </div>
    <div data-testid={modeTestId}><Picker label={modeLabel} options={modeOptions(modes)} value={mode} onChange={onMode} /></div>
    <div className="cmt-quota-input-row">
      <input type="number" inputMode="numeric" min={1} step={1} aria-label={valueLabel} value={value} onChange={(event) => onValue(event.target.value)} />
      <span className="cmt-ceiling">a day</span>
    </div>
    {note && <p className="cmt-meta-line" role="status">{note}</p>}
  </div>;
}

function NetworkQuotaRow({ project, network, sender, candidates = [], onOpen, onUpdate, onResume, onConfirmed }) {
  // Compared by content: reading the page again must not undo what is being typed in the other rows.
  const knownText = JSON.stringify(buildKnownAccounts(network, candidates));
  const known = useMemo(() => JSON.parse(knownText), [knownText]);
  const initialChoice = useCallback(() => {
    if (network.handle) {
      const match = known.find((item) => sameHandle(network.id, item.handle, network.handle));
      return match ? match.handle : OTHER_ACCOUNT;
    }
    if (known.length === 1) return known[0].handle;
    if (known.length > 1) return "";
    return OTHER_ACCOUNT;
  }, [network.id, network.handle, known]);
  const [choice, setChoice] = useState(initialChoice);
  const [customHandle, setCustomHandle] = useState("");
  const [isOn, setIsOn] = useState(Boolean(network.isOn));
  const [dailyMax, setDailyMax] = useState(String(network.dailyMax ?? 2));
  const [ownAnswersOn, setOwnAnswersOn] = useState(Boolean(network.ownAnswersOn));
  const [ownDailyMax, setOwnDailyMax] = useState(String(network.ownDailyMax ?? 20));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needsConsent, setNeedsConsent] = useState(false);

  useEffect(() => {
    setChoice(initialChoice());
    setCustomHandle("");
    setIsOn(Boolean(network.isOn));
    setDailyMax(String(network.dailyMax ?? 2));
    setOwnAnswersOn(Boolean(network.ownAnswersOn));
    setOwnDailyMax(String(network.ownDailyMax ?? 20));
  }, [initialChoice, network.isOn, network.dailyMax, network.ownAnswersOn, network.ownDailyMax]);

  const effectiveHandle = choice === OTHER_ACCOUNT ? customHandle.trim() : choice;
  const savedClean = cleanHandle(network.id, network.handle || "");
  const effectiveClean = cleanHandle(network.id, effectiveHandle);
  const isTyped = choice === OTHER_ACCOUNT && Boolean(effectiveClean);
  const handleDirty = (isOn || ownAnswersOn || Boolean(savedClean) || isTyped)
    && effectiveClean.toLowerCase() !== savedClean.toLowerCase()
    && (Boolean(effectiveClean) || Boolean(savedClean));

  const dirty = handleDirty
    || isOn !== Boolean(network.isOn)
    || Number(dailyMax) !== Number(network.dailyMax)
    || ownAnswersOn !== Boolean(network.ownAnswersOn)
    || (network.ownModes?.length > 0 && Number(ownDailyMax) !== Number(network.ownDailyMax ?? 20));

  const pickerOptions = useMemo(() => {
    const opts = [];
    if (choice === "" && known.length > 1) opts.push({ value: "", label: "Choose an account" });
    for (const item of known) opts.push({ value: item.handle, label: `${formatHandle(network.id, item.handle)} · ${SOURCE_LABELS[item.source] || item.source}` });
    opts.push({ value: OTHER_ACCOUNT, label: "Another account" });
    return opts;
  }, [known, choice, network.id]);

  const selectedKnown = known.find((item) => item.handle === choice) || null;

  const run = async (work) => {
    setError("");
    setNeedsConsent(false);
    setBusy(true);
    try { await work(); } catch (failure) {
      setError(failure.message);
      setNeedsConsent(failure.code === "consentInNoyau");
    } finally { setBusy(false); }
  };
  const askNoyau = (op, change, rest = null) => run(async () => {
    const { confirmed } = await noyau.comments({ op, project, network: network.id, ...(change ? { change } : {}) });
    if (!confirmed) return;
    // Noyau's window saves only the part it shows. The other part needs no consent: it is saved from here.
    if (rest) await onUpdate(network.id, rest);
    await onConfirmed();
  });

  const othersPart = { isOn, ...(isOn ? { dailyMax: Number(dailyMax) } : {}) };
  const ownPart = network.ownModes?.length > 0 ? { ownAnswersOn, ...(ownAnswersOn ? { ownDailyMax: Number(ownDailyMax) } : {}) } : {};
  const settings = { ...othersPart, ...ownPart };
  const rises = (value, saved, advice) => Number(value) > saved && Number(value) > advice;
  const asksOthers = isOn && NEEDS_CONSENT.has(network.mode) && (handleDirty || !network.isOn || rises(dailyMax, network.dailyMax, network.adviceDailyMax));
  const asksOwn = ownAnswersOn && NEEDS_CONSENT.has(network.ownMode) && (handleDirty || !network.ownAnswersOn || rises(ownDailyMax, network.ownDailyMax, network.ownAdviceDailyMax));

  const askToSave = () => askNoyau("settings", { ...settings, account: effectiveHandle }, asksOthers === asksOwn ? null : asksOwn ? othersPart : ownPart);

  const save = () => {
    setNeedsConsent(false);
    if ((isOn && !isDailyNumber(dailyMax)) || (ownAnswersOn && !isDailyNumber(ownDailyMax))) return setError("Enter a whole number, 1 or more.");
    if (asksOthers || asksOwn) return askToSave();
    if ((isOn || ownAnswersOn) && !effectiveHandle) return setError(`Choose or enter the ${network.label} account first.`);
    return run(() => onUpdate(network.id, { ...settings, handle: effectiveHandle }));
  };

  // A manual mode applies at once. Any other is allowed in Noyau's window, which also turns that kind on.
  const pickMode = (field, toggle) => (mode) => (NEEDS_CONSENT.has(mode)
    ? askNoyau("settings", { [field]: mode, [toggle]: true, ...(effectiveHandle ? { account: effectiveHandle } : {}) })
    : run(() => onUpdate(network.id, { [field]: mode })));

  const needsApi = sender?.connected === false && ((network.isOn && USES_API.has(network.mode)) || (network.ownAnswersOn && USES_API.has(network.ownMode)));
  return <div className="cmt-net-row" data-testid={`cmt-net-${network.id}`}>
    <div className="cmt-net-head">
      <div className="cmt-net-title">
        <span>{network.label}</span>
        {network.handle && <span className="cmt-net-handle">{formatHandle(network.id, network.handle)}</span>}
        {network.blocked && <span className="cmt-badge cmt-badge--warn">Paused</span>}
      </div>
      {network.blocked && <Button size="sm" onClick={() => onResume(network.id)}>Resume</Button>}
    </div>

    <div className="cmt-account-row">
      {known.length > 0 ? (
        <>
          <div className="cmt-account-bar">
            <Picker
              label={`${network.label} account`}
              options={pickerOptions}
              value={choice}
              onChange={(next) => { setChoice(next); setError(""); setNeedsConsent(false); }}
            />
          </div>
          {selectedKnown?.source === "folder" && (
            <p className="cmt-meta-line">Found in project files (not verified). Make sure this is the exact account you own.</p>
          )}
          {choice === OTHER_ACCOUNT && (
            <div className="cmt-handle-row">
              <input
                type="text"
                placeholder={handleExample(network)}
                aria-label={`${network.label} other account`}
                value={customHandle}
                onChange={(e) => { setCustomHandle(e.target.value); setError(""); }}
              />
            </div>
          )}
        </>
      ) : (
        <div className="cmt-account-empty" data-testid={`cmt-account-empty-${network.id}`}>
          <span>No {network.label} account found for this project yet.</span>
          {onOpen && !TYPED_ONLY.has(network.id) && (
            <Button size="sm" onClick={() => onOpen("accounts")}>Add in Accounts</Button>
          )}
          {(isOn || ownAnswersOn || TYPED_ONLY.has(network.id)) && (
            <div className="cmt-handle-row">
              <input
                type="text"
                placeholder={handleExample(network)}
                aria-label={`${network.label} account`}
                value={customHandle}
                onChange={(e) => { setCustomHandle(e.target.value); setError(""); }}
              />
            </div>
          )}
        </div>
      )}
    </div>

    {needsApi && <div className="cmt-account-empty" data-testid={`cmt-no-api-${network.id}`}>
      <span>The {network.label} API is not connected: nothing leaves this way yet.</span>
      <Button size="sm" disabled={busy} onClick={() => askNoyau("connect")}>Connect {network.label} API</Button>
    </div>}

    <div className="cmt-net-controls">
      <ModeBox
        title="Comments on others’ posts" toggleLabel={`${network.label} comments on others' posts`} count={`${network.sentTodayComments ?? 0}/${network.dailyMax} today`}
        isOn={isOn} onToggle={setIsOn}
        modes={network.modes} mode={network.mode} modeLabel={`${network.label} comments mode`} modeTestId={`cmt-mode-${network.id}`} onMode={pickMode("mode", "isOn")}
        value={dailyMax} valueLabel={`${network.label} daily comments quota`} onValue={setDailyMax} note={dailyNote(dailyMax, network.adviceDailyMax, network.mostBySpacing)}
      />
      {network.ownModes?.length > 0 && <ModeBox
        title="Answers under own posts" toggleLabel={`${network.label} answers under own posts`} count={`${network.sentTodayOwn ?? 0}/${network.ownDailyMax ?? 20} today`}
        isOn={ownAnswersOn} onToggle={setOwnAnswersOn}
        modes={network.ownModes} mode={network.ownMode} modeLabel={`${network.label} answers mode`} modeTestId={`cmt-own-mode-${network.id}`} onMode={pickMode("ownMode", "ownAnswersOn")}
        value={ownDailyMax} valueLabel={`${network.label} daily own-post answers quota`} onValue={setOwnDailyMax} note={dailyNote(ownDailyMax, network.ownAdviceDailyMax)}
      />}

      {dirty && <div className="cmt-card-actions">
        <Button kind="primary" busy={busy} onClick={save}>Save</Button>
      </div>}
    </div>
    {error && (needsConsent ? (
      <div className="cmt-consent-notice" role="alert">
        <p className="field-error">{error}</p>
        <Button kind="secondary" busy={busy} onClick={askToSave}>Confirm in Noyau</Button>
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

export function Comments({ project, refreshed, onOpen }) {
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
  const start = async () => {
    setPauseBusy(true);
    setError("");
    try { if ((await noyau.comments({ op: "start", project })).confirmed) await load(); }
    catch (failure) { setError(failure.message); }
    finally { setPauseBusy(false); }
  };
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
          {!hasRun && <Button kind="primary" busy={pauseBusy} onClick={start} data-testid="cmt-start-btn">Start comments</Button>}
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
          <h2>Networks</h2>
          <p>For each network: the account, how comments leave, and how many a day. Noyau asks you before anything becomes automatic.</p>
        </div>
      </div>
      <div className="cmt-quotas">
        {filteredNetworks.map((net) => (
          <NetworkQuotaRow
            key={net.id}
            project={project}
            network={net}
            sender={data.senders?.[net.id]}
            onConfirmed={load}
            candidates={data.accountOptions?.[net.id] || []}
            onOpen={onOpen}
            onUpdate={(id, body) => apply(() => noyau.put(`/comments/networks/${encodeURIComponent(id)}`, { project, ...body }))}
            onResume={(id) => apply(() => noyau.post(`/comments/networks/${encodeURIComponent(id)}/resume`, { project }))}
          />
        ))}
      </div>
    </div>
  </section>;
}
