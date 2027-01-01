import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { noyau, withQuery } from "./bridge.js";
import { leftToSave, needsConsent as isConsentMode } from "./comment-save.js";
import { openCard, pasteKeys, publishNote, waitNote } from "./comment-open.js";
import { RoundLine } from "./comment-round.jsx";
import { ACTIONS, buttonsOf, hasAccount, lacksComputer, momentText, ownNote, ownSetupOf, reasonOf, secondStepOf, sentenceOf, setupOf, sortNetworks, STATES } from "./comment-setup.js";
import { copyText } from "./copy.js";
import { NetworkIcon } from "./network-icon.jsx";
import { Banner, Button, Empty, Icon, Skeleton } from "./ui.jsx";
import "./comments.css";

const PASTE_KEYS = pasteKeys(navigator);
const LONGEST_TIMER_MS = 86_400_000;
const OTHER_ACCOUNT = "__other__";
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
  browserAuto: "Automatic, on your computer",
  browser: "Prepared, you press Send",
  copy: "Copy + open",
  auto: "Official API, automatic (advanced)",
  tap: "Official API, you tap Send (advanced)",
};
const MODE_HELP = {
  browserAuto: "Your computer posts from the browser where you are signed in.",
  browser: "Your computer types the comment in your browser. You press Send.",
  copy: "Noyau writes the comment. You paste it and send it.",
  auto: (label) => `Noyau posts through ${label}'s official API. It needs a permission to write, separate from the read-only key of your figures.`,
  tap: (label) => `You tap Send, and Noyau posts through ${label}'s official API. It needs a permission to write, separate from the read-only key of your figures.`,
};
const helpOf = (mode, label) => (typeof MODE_HELP[mode] === "function" ? MODE_HELP[mode](label) : MODE_HELP[mode]);
const USES_API = new Set(["tap", "auto"]);
// The computer first, the official API last, whatever order Noyau lists them in.
const modeOptions = (modes) => Object.keys(MODE_LABELS).filter((mode) => modes.includes(mode)).map((mode) => ({ value: mode, label: MODE_LABELS[mode] }));

const isDailyNumber = (value) => Number.isSafeInteger(Number(value)) && Number(value) >= 1;
function dailyNote(value, advice, mostBySpacing) {
  const count = Number(value);
  if (mostBySpacing && count > mostBySpacing) return `Noyau leaves 30 minutes between two comments: at most ${mostBySpacing} can go out in a day.`;
  return advice && count > advice ? `Above ${advice} a day, a new account can look like spam.` : "";
}

const FILTER_FROM = 5;
const STATUS_META = {
  sent: { label: "Sent", tone: "good" },
  skipped: { label: "Skipped", tone: "" },
  refused: { label: "Not sent: Noyau’s rule", tone: "" },
  rejected: { label: "Refused by the site", tone: "warn" },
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

function ModeBox({ title, label, count, note, onConnectApi, busy, isOn, onToggle, toggleLabel, modeLabel, modes, mode, onMode, modeTestId, value, valueLabel, onValue }) {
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
    <p className="cmt-meta-line">{helpOf(mode, label)}</p>
    {onConnectApi && USES_API.has(mode) && <Button size="sm" busy={busy} onClick={onConnectApi}>Connect {label} API</Button>}
    {note && <p className="cmt-meta-line" role="status">{note}</p>}
  </div>;
}

function NetworkRow({ project, network, sender, candidates = [], isOpen, onToggle, onUpdate, onResume, onConfirmed }) {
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
  const [isTyping, setIsTyping] = useState(false);
  const bodyId = useId();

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
    // The rows are read again even when this second save fails: its error is then shown over what is really saved.
    try { if (rest) await onUpdate(network.id, rest); } finally { await onConfirmed(); }
  });

  const settings = {
    isOn,
    ...(isOn ? { dailyMax: Number(dailyMax) } : {}),
    ...(network.ownModes?.length > 0 ? { ownAnswersOn, ...(ownAnswersOn ? { ownDailyMax: Number(ownDailyMax) } : {}) } : {}),
  };
  const rises = (value, saved, advice) => Number(value) > saved && Number(value) > advice;
  const asksOthers = isOn && isConsentMode(network.mode) && (handleDirty || !network.isOn || rises(dailyMax, network.dailyMax, network.adviceDailyMax));
  const asksOwn = ownAnswersOn && isConsentMode(network.ownMode) && (handleDirty || !network.ownAnswersOn || rises(ownDailyMax, network.ownDailyMax, network.ownAdviceDailyMax));

  const askToSave = () => askNoyau("settings", { ...settings, account: effectiveHandle }, leftToSave(network, { isOn, dailyMax, ownAnswersOn, ownDailyMax }));

  const save = () => {
    setNeedsConsent(false);
    if ((isOn && !isDailyNumber(dailyMax)) || (ownAnswersOn && !isDailyNumber(ownDailyMax))) return setError("Enter a whole number, 1 or more.");
    if (asksOthers || asksOwn) return askToSave();
    if ((isOn || ownAnswersOn) && !effectiveHandle) return setError(`Choose or enter the ${network.label} account first.`);
    return run(() => onUpdate(network.id, { ...settings, handle: effectiveClean }));
  };

  // A manual mode applies at once. Any other is allowed in Noyau's window, which also turns that kind on.
  const pickMode = (field, toggle) => (mode) => (isConsentMode(mode)
    ? askNoyau("settings", { [field]: mode, [toggle]: true, ...(effectiveHandle ? { account: effectiveHandle } : {}) })
    : run(() => onUpdate(network.id, { [field]: mode })));

  const setup = setupOf(network);
  const state = STATES[setup.state] || { label: "On", tone: "" };
  // An older Noyau has no window that connects an account: there, the name is typed.
  const canConnect = Boolean(network.setup);
  const isKnown = hasAccount(network, candidates);
  const buttons = buttonsOf(setup);
  const act = (action, { change } = buttons.main) => {
    if (action === "byHand") return run(() => onUpdate(network.id, { ownMode: "copy" }));
    if (action === "resume") return run(() => onResume(network.id));
    if (action === "connect") return askNoyau("connect");
    if (action === "chrome" || action === "computer") return run(() => noyau.comments({ op: "open", project, target: action }));
    if (action === "useComputer") return askNoyau("settings", change);
    return askNoyau("account", effectiveHandle ? { account: effectiveHandle } : null);
  };
  // Found, not kept yet: the window reads the account in Chrome before it asks to use it.
  const accountLabel = !isKnown ? `Connect ${network.label}` : known.length === 1 ? `Use ${formatHandle(network.id, known[0].handle)}` : "Choose the account";
  const actionLabel = (action) => (action === "account" ? accountLabel : ACTIONS[action]);
  const canConnectApi = canConnect && sender?.connected === false;
  const needsApi = !canConnect && sender?.connected === false && ((network.isOn && USES_API.has(network.mode)) || (network.ownAnswersOn && USES_API.has(network.ownMode)));
  const sentToday = (network.sentTodayComments || 0) + (network.sentTodayOwn || 0);
  const lineReason = setup.state === "off" ? (network.handle ? "" : isKnown ? "Account found, not chosen yet" : "No account yet") : reasonOf(setup);
  const note = ownNote(setup);
  const own = ownSetupOf(setup);
  const second = secondStepOf(setup);
  const handleText = network.handle ? formatHandle(network.id, network.handle) : "";
  const typedField = <div className="cmt-handle-row">
    <input type="text" placeholder={handleExample(network)} aria-label={known.length ? `${network.label} other account` : `${network.label} account`} value={customHandle}
      onChange={(event) => { setCustomHandle(event.target.value); setError(""); }} />
  </div>;
  return <div className="cmt-net" data-testid={`cmt-net-${network.id}`} data-state={setup.state}>
    <div className="cmt-net-line">
      <button type="button" className="cmt-net-toggle" aria-expanded={isOpen} aria-controls={bodyId} onClick={onToggle}>
        <span className="cmt-net-chevron"><Icon name="right" size={14} /></span>
        <NetworkIcon network={network.id} size={18} />
        <span className="cmt-net-names">
          <span className="cmt-net-title"><span className="cmt-net-name">{network.label}</span><span className={`cmt-badge cmt-state${state.tone ? ` cmt-badge--${state.tone}` : ""}`}>{state.label}</span></span>
          <span className="cmt-net-sub">{handleText && <span>{handleText}</span>}{handleText && lineReason && <span className="cmt-net-dot" aria-hidden="true"> · </span>}{lineReason && <span>{lineReason}</span>}{note && <span className="cmt-net-dot" aria-hidden="true"> · </span>}{note && <span>{note}</span>}</span>
        </span>
        {(network.isOn || network.ownAnswersOn) && <span className="cmt-net-count">{sentToday} sent today</span>}
      </button>
      {setup.action && ACTIONS[setup.action] && <div className={`cmt-net-action${["useComputer", "chrome", "computer"].includes(setup.action) || (setup.action === "account" && isKnown) ? " cmt-net-action--wide" : ""}`}><Button busy={busy} onClick={() => act(setup.action)}>{actionLabel(setup.action)}</Button></div>}
    </div>
    {error && !isOpen && <p className="field-error cmt-net-error" role="alert">{error}</p>}
    {isOpen && <div className="cmt-net-row" id={bodyId} role="group" aria-label={`${network.label} settings`}>
    {setup.message && setup.code !== "noAccount" && <div className="cmt-step" data-testid={`cmt-step-${network.id}`}>
      <p>{sentenceOf(setup)}</p>
      {setup.checkedAt && <p className="cmt-meta-line">Last check: {momentText(setup.checkedAt)}.</p>}
      {setup.until && <p className="cmt-meta-line">Until {momentText(setup.until)}.</p>}
      {second && <Button size="sm" kind="ghost" busy={busy} onClick={() => act(second)}>{ACTIONS[second]}</Button>}
    </div>}
    {note && <div className="cmt-step cmt-step--own" data-testid={`cmt-own-step-${network.id}`}>
      <p>{own.message}</p>
      {ACTIONS[own.action] && own.action !== "resume" && <Button size="sm" busy={busy} onClick={() => act(own.action, buttons.own)}>{ACTIONS[own.action]}</Button>}
    </div>}

    <div className="cmt-account-row">
      {known.length > 0 && <div className="cmt-account-bar">
        <Picker label={`${network.label} account`} options={pickerOptions} value={choice} onChange={(next) => { setChoice(next); setError(""); setNeedsConsent(false); }} />
        {canConnect && !lacksComputer(setup) && <Button kind="ghost" busy={busy} onClick={() => act("account")}>{setup.state === "ready" ? "Check again" : "Read the account in my browser"}</Button>}
      </div>}
      {selectedKnown?.source === "folder" && <p className="cmt-meta-line">Found in project files (not verified). Make sure this is the exact account you own.</p>}
      {known.length > 0 && choice === OTHER_ACCOUNT && typedField}
      {!known.length && <div className="cmt-account-empty" data-testid={`cmt-account-empty-${network.id}`}>
        {canConnect ? <>
          <span>Sign in yourself in your browser. Noyau then reads the account name on the page and asks you before it keeps it.</span>
          {!isTyping && <Button kind="ghost" onClick={() => setIsTyping(true)}>Type the name instead</Button>}
        </> : <span>No {network.label} account found for this project yet.</span>}
        {(isTyping || !canConnect) && typedField}
        {isTyping && <span>A typed name is not checked: this network stays “To do” until the account is read in your browser.</span>}
      </div>}
    </div>

    {needsApi && <div className="cmt-account-empty" data-testid={`cmt-no-api-${network.id}`}>
      <span>The official {network.label} API is not connected: nothing leaves this way yet.</span>
      <Button size="sm" disabled={busy} onClick={() => askNoyau("connect")}>Connect {network.label} API</Button>
    </div>}

    <div className="cmt-net-controls">
      <ModeBox
        label={network.label} title="Comments on others’ posts" toggleLabel={`${network.label} comments on others' posts`} count={`${network.sentTodayComments ?? 0}/${network.dailyMax} today`}
        isOn={isOn} onToggle={setIsOn}
        modes={network.modes} mode={network.mode} modeLabel={`${network.label} comments mode`} modeTestId={`cmt-mode-${network.id}`} onMode={pickMode("mode", "isOn")}
        busy={busy} onConnectApi={canConnectApi ? () => act("connect") : null}
        value={dailyMax} valueLabel={`${network.label} daily comments quota`} onValue={setDailyMax} note={dailyNote(dailyMax, network.adviceDailyMax, network.mostBySpacing)}
      />
      {network.ownModes?.length > 0 && <ModeBox
        label={network.label} title="Answers under own posts" toggleLabel={`${network.label} answers under own posts`} count={`${network.sentTodayOwn ?? 0}/${network.ownDailyMax ?? 20} today`}
        isOn={ownAnswersOn} onToggle={setOwnAnswersOn}
        modes={network.ownModes} mode={network.ownMode} modeLabel={`${network.label} answers mode`} modeTestId={`cmt-own-mode-${network.id}`} onMode={pickMode("ownMode", "ownAnswersOn")}
        busy={busy} onConnectApi={canConnectApi ? () => act("connect") : null}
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
    </div>}
  </div>;
}

function QueueCard({ card, label, onDue, onEdit, onOpen, onSend, onSettle, onSkip }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(card.text);
  const [copied, setCopied] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { if (!editing) setDraft(card.text); }, [card.text, editing]);

  const run = async (work) => {
    setError("");
    setBusy(true);
    try { await work(); } catch (failure) { setError(failure.message); } finally { setBusy(false); }
  };

  // The button comes back by itself when the wait ends.
  const until = card.wait?.until;
  const due = useRef(onDue);
  due.current = onDue;
  useEffect(() => {
    if (!until || until - Date.now() > LONGEST_TIMER_MS) return undefined;
    const timer = setTimeout(() => due.current(), Math.max(0, until - Date.now()) + 1000);
    return () => clearTimeout(timer);
  }, [until]);

  const openAndPublish = (anyway = false) => run(async () => {
    setCopied(copyText(card.text));
    await openCard(card, { mark: onOpen, open: noyau.open, settle: onSettle, anyway });
  });
  const openPost = () => run(() => noyau.open(card.url));

  const isTapOrAuto = card.mode === "tap" || card.mode === "auto";
  const isWaitingOutcome = card.status === "opened" || card.status === "prepared";
  const isSending = card.status === "sending";
  const isByHand = !isTapOrAuto && ["ready", "opened"].includes(card.status);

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
      <button type="button" className="cmt-post-link" onClick={openPost}>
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

    {!editing && isByHand && <p className="cmt-meta-line">{publishNote(card, { account: formatHandle(card.network, card.account), keys: PASTE_KEYS, isCopied: copied })}</p>}
    {!editing && (isSending ? (
      <p className="cmt-meta-line" role="status">Sending… Waiting for confirmation from Noyau.</p>
    ) : (
      <div className="cmt-card-actions">
        {/* Keyed apart: a press or a focus on "Open and publish" must not carry over to "Sent". */}
        {isWaitingOutcome ? (
          <Fragment key="outcome">
            <Button kind="primary" busy={busy} onClick={() => run(() => onSettle(card.id, "sent"))}>Sent</Button>
            <Button busy={busy} onClick={() => run(() => onSettle(card.id, "notSent"))}>Not sent</Button>
            <Button kind="danger" busy={busy} onClick={() => run(() => onSettle(card.id, "refused"))}>Site refused</Button>
            <Button kind="ghost" icon="external" onClick={openPost}>Open post</Button>
          </Fragment>
        ) : (
          <Fragment key="publish">
            {isTapOrAuto ? (
              <Button kind="primary" busy={busy} disabled={Boolean(card.wait)} onClick={() => run(() => onSend(card.id))}>Send</Button>
            ) : (
              <Button kind="primary" icon="copy" busy={busy} disabled={Boolean(card.wait)} onClick={() => openAndPublish()}>
                Open and publish
              </Button>
            )}
            {card.wait?.canPostAnyway && <Button busy={busy} onClick={() => openAndPublish(true)}>Post anyway</Button>}
            <Button icon="edit" onClick={() => setEditing(true)}>Edit</Button>
            <Button kind="ghost" busy={busy} onClick={() => run(() => onSkip(card.id))}>Skip</Button>
          </Fragment>
        )}
      </div>
    ))}

    {card.wait && <p className="cmt-meta-line">{waitNote(card.wait, label)}</p>}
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
  // Everything starts closed: the closed lines say it all, and the page stays short.
  const [opened, setOpened] = useState({});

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

  const networks = sortNetworks(data.networks || [], data.accountOptions);
  const queue = data.queue || [];
  const history = data.log || [];
  const logTotal = Math.max(Number(data.logTotal || 0), history.length);
  const hasMoreHistory = history.length < logTotal;
  // Little to sort through: the filter would only push the networks down.
  const hasFilter = networkFilter !== "all" || queue.length + logTotal > FILTER_FROM;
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

  const toggle = (id) => setOpened((before) => ({ ...before, [id]: !before[id] }));
  const withAccount = filteredNetworks.filter((net) => net.hasAccount);
  const withoutAccount = filteredNetworks.filter((net) => !net.hasAccount);
  const isGroupOpen = Boolean(opened.noAccount) || (networkFilter !== "all" && withoutAccount.length > 0);
  const row = (net) => <NetworkRow
    key={net.id}
    project={project}
    network={net}
    sender={data.senders?.[net.id]}
    candidates={data.accountOptions?.[net.id] || []}
    isOpen={Boolean(opened[net.id])}
    onToggle={() => toggle(net.id)}
    onConfirmed={load}
    onUpdate={(id, body) => apply(() => noyau.put(`/comments/networks/${encodeURIComponent(id)}`, { project, ...body }))}
    onResume={(id) => apply(() => noyau.post(`/comments/networks/${encodeURIComponent(id)}/resume`, { project }))}
  />;
  const askRound = async () => {
    setPauseBusy(true);
    setError("");
    try { if ((await noyau.comments({ op: "round", project })).confirmed) await load(); }
    catch (failure) { setError(failure.message); }
    finally { setPauseBusy(false); }
  };
  const openInNoyau = (target) => noyau.comments({ op: "open", project, target }).catch((failure) => setError(failure.message));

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

      {hasRun && <RoundLine round={data.round} isPaused={isPaused} busy={pauseBusy} onStart={askRound} onOpen={openInNoyau} />}

      {hasFilter && <div className="panel-body cmt-filter">
        <div className="chips" role="group" aria-label="Filter by network">
          <button type="button" className="chip" aria-pressed={networkFilter === "all"} onClick={() => setNetworkFilter("all")}>
            All ({queue.length})
          </button>
          {networks.filter((net) => net.hasAccount || queue.some((card) => card.network === net.id)).map((net) => {
            const count = queue.filter((c) => c.network === net.id).length;
            return <button key={net.id} type="button" className="chip" aria-pressed={networkFilter === net.id} onClick={() => setNetworkFilter(net.id)}>
              {net.label}{count > 0 ? ` (${count})` : ""}
            </button>;
          })}
        </div>
      </div>}
    </div>

    <div className="panel" data-testid="cmt-networks">
      <div className="panel-head">
        <div>
          <h2>Networks</h2>
          <p>Open one to change its account, how comments leave, and how many a day.</p>
        </div>
      </div>
      {withAccount.map(row)}
      {withoutAccount.length > 0 && <div className="cmt-net cmt-net-group">
        <div className="cmt-net-line">
          <button type="button" className="cmt-net-toggle" aria-expanded={isGroupOpen} aria-controls="cmt-no-account" onClick={() => toggle("noAccount")}>
            <span className="cmt-net-chevron"><Icon name="right" size={14} /></span>
            <span className="cmt-net-names"><span className="cmt-net-title">No account yet ({withoutAccount.length})</span><span className="cmt-net-sub">{withoutAccount.map(({ label }) => label).join(", ")}</span></span>
          </button>
        </div>
        {isGroupOpen && <div id="cmt-no-account" className="cmt-net-nested">{withoutAccount.map(row)}</div>}
      </div>}
    </div>

    {filteredQueue.length === 0 ? <p className="cmt-queue-empty" data-testid="cmt-queue-empty"><strong>No comments waiting.</strong> Those that need you appear here.</p> : <div className="stack">
      <div className="section-head">
        <div>
          <h2>Waiting queue ({filteredQueue.length})</h2>
          <p>Review, edit, send, open and publish, or skip comments prepared for your project.</p>
        </div>
      </div>
        <div className="cmt-queue">
          {filteredQueue.map((card) => (
            <QueueCard
              key={card.id}
              card={card}
              onEdit={(id, text) => apply(() => noyau.patch(`/comments/cards/${encodeURIComponent(id)}`, { project, text }))}
              label={networks.find((network) => network.id === card.network)?.label || card.network}
              onDue={() => apply(() => noyau.get(withQuery("/comments", { project }))).catch(() => {})}
              onOpen={(id, anyway) => apply(() => noyau.post(`/comments/cards/${encodeURIComponent(id)}/open`, { project, ...(anyway ? { anyway: true } : {}) }))}
              onSend={(id) => apply(() => noyau.post(`/comments/cards/${encodeURIComponent(id)}/send`, { project }))}
              onSettle={(id, outcome) => apply(() => noyau.post(`/comments/cards/${encodeURIComponent(id)}/outcome`, { project, outcome }))}
              onSkip={(id) => apply(() => noyau.post(`/comments/cards/${encodeURIComponent(id)}/skip`, { project }))}
            />
          ))}
        </div>
    </div>}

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
                    <td className="cmt-history-status"><span className={`cmt-badge${st.tone ? ` cmt-badge--${st.tone}` : ""}`}>{st.label}</span>{item.detail && <p className="cmt-meta-line">{item.detail}</p>}</td>
                    <td>{item.decidedBy || ""}</td>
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
                {item.detail && <p className="cmt-history-why">{item.detail}</p>}
                <p className="cmt-meta-line">{item.text}</p>
                <p className="cmt-meta-line">{[MODE_LABELS[item.mode] || item.mode, item.decidedBy].filter(Boolean).join(" · ")}</p>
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
  </section>;
}
