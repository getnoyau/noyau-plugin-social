// How the Comments tab orders and names what Noyau's server says of each network and of the daily round. Pure.
export const STATES = {
  ready: { label: "Ready", tone: "good" },
  manual: { label: "By hand", tone: "" },
  todo: { label: "To do", tone: "todo" },
  paused: { label: "Paused", tone: "warn" },
  off: { label: "Off", tone: "" },
};
// The closed line: a few words. The whole sentence comes from the server and is shown when the network is open.
const REASONS = {
  chromeMissing: "Chrome not connected", neverChecked: "Not checked yet", checkOld: "Last check too old", signedOut: "Signed out in your browser", otherAccount: "Another account is signed in",
  unreadable: "Account could not be read", apiMissing: "Official API not connected", writeMissing: "No permission to write", apiExpired: "Permission expired",
  apiOtherAccount: "API of another account", notStarted: "Comments not started", signedIn: "Signed in", apiConnected: "Official API", byHand: "You post each one",
  screenHelper: "Helper app not installed", screenPermission: "Computer permission missing", screenOff: "Computer control is off", screenNotAllowed: "Computer control not allowed here", screenShared: "Shared project: allow it in its settings",
  screenService: "Noyau needs an update step", screenUnavailable: "This computer cannot be used", screenNotOwner: "This computer cannot be used", switches: "Noyau switches account",
  answersNeedHelper: "Needs the next helper app", answersComing: "Coming on this computer", ownPostsUnread: "Your posts could not be read",
  refusedPause: "Resting after a refusal", refusedTwice: "Refused twice", retryLater: "Waiting for the site", paused: "Comments paused",
};
export const reasonOf = (setup) => REASONS[setup?.code] || "";
/** The whole sentence, once open. The server's one for the helper also names a command: here a button does it. */
export const sentenceOf = (setup) => (setup.code === "screenHelper" ? "Computer control needs its helper app on this Mac." : setup.message);

// Comments on others' posts speak for the network. When its answers have something of their own to say, they say it after.
export const ownSetupOf = (setup) => (setup?.kind === "others" && ["todo", "paused"].includes(setup.kinds?.own?.state) ? setup.kinds.own : null);
export function ownNote(setup) {
  const own = ownSetupOf(setup);
  if (!own || own.code === setup.code) return "";
  const reason = reasonOf(own) || STATES[own.state].label;
  return `Answers: ${reason[0].toLowerCase()}${reason.slice(1)}`;
}

export const ACTIONS = {
  check: "Check setup", signIn: "Sign in", connect: "Connect API", useComputer: "Use my computer instead", resume: "Resume", account: "Connect", byHand: "Answer by hand", computer: "Set up computer control", chrome: "Use Noyau for Chrome",
};

export const hasAccount = (network, candidates = []) => Boolean(network.handle) || candidates.length > 0;
const isOn = (network) => Boolean(network.isOn || network.ownAnswersOn);

// Account and switched on, then account only, then none. The order inside each group is Noyau's.
export function sortNetworks(networks, accountOptions = {}) {
  const rank = (network) => (!hasAccount(network, accountOptions[network.id]) ? 2 : isOn(network) ? 0 : 1);
  return networks.map((network, index) => ({ network, index, rank: rank(network) })).sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ network, rank: group }) => ({ ...network, hasAccount: group < 2 }));
}

const COMPUTER = "browserAuto";
const ON_COMPUTER = ["browser", COMPUTER];
// `step` is the true one when Noyau gives older versions of this plugin another they know. Never a step the server refuses: the computer only where it is a way of this network.
function trueStep(setup, { mode, modes = [] }) {
  const { step, ...rest } = setup;
  const action = step === undefined ? setup.action : step;
  const canMove = modes.includes(COMPUTER);
  if (action === "useComputer" && !canMove) return { ...rest, action: "byHand" };
  // A Noyau that does not offer the computer beside a way that works still accepts it.
  if (!action && canMove && !ON_COMPUTER.includes(mode) && ["manual", "ready"].includes(setup.state)) return { ...rest, action: "useComputer" };
  return { ...rest, action };
}

// An older Noyau does not check anything: On or Off is all that can be said.
export function setupOf(network) {
  if (!network.setup) return { state: isOn(network) ? "unknown" : "off", code: null, action: network.blocked ? "resume" : null, message: "" };
  const ways = { others: { mode: network.mode, modes: network.modes }, own: { mode: network.ownMode, modes: network.ownModes } };
  const kinds = Object.fromEntries(Object.entries(network.setup.kinds || {}).map(([kind, setup]) => [kind, trueStep(setup, ways[kind] || {})]));
  return { ...trueStep(network.setup, ways[network.setup.kind] || {}), kinds };
}

/** Nothing can be read on this computer yet: its own step comes first. */
export const lacksComputer = (setup) => Boolean(setup.code?.startsWith("screen"));

/** The second way out, shown small once the network is open. The official API has its own button there. */
export const secondStepOf = (setup) => (["chrome", "useComputer"].includes(setup.alsoAction) && setup.alsoAction !== setup.action ? setup.alsoAction : null);

const dayOf = (time, timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(time);
const DAY_MS = 86_400_000;
// "today at 09:00", in the time zone of the person reading.
export function momentText(time, { now = Date.now(), timeZone, locale } = {}) {
  const hour = new Intl.DateTimeFormat(locale, { timeZone, hour: "2-digit", minute: "2-digit" }).format(time);
  const near = { [dayOf(now, timeZone)]: "today", [dayOf(now + DAY_MS, timeZone)]: "tomorrow", [dayOf(now - DAY_MS, timeZone)]: "yesterday" }[dayOf(time, timeZone)];
  return `${near || new Intl.DateTimeFormat(locale, { timeZone, weekday: "short", day: "numeric", month: "short" }).format(time)} at ${hour}`;
}

const count = (value, one, many) => `${value} ${value === 1 ? one : many}`;
export function lastRoundText(last) {
  if (last.isInterrupted) return "stopped before its end";
  const found = count(last.found, "post found", "posts found");
  if (!last.proposed) return last.found ? `${found}, none suitable` : "no post found";
  const waiting = Math.max(0, last.proposed - last.sent);
  return [found, last.sent ? `${last.sent} sent` : "", waiting ? count(waiting, "comment prepared", "comments prepared") : ""].filter(Boolean).join(", ");
}

const onComputer = (kind) => (kind === "own" ? { ownMode: COMPUTER, ownAnswersOn: true } : { mode: COMPUTER, isOn: true });
/** What "Use my computer instead" asks for: each button speaks for its own line, comments on others' posts or answers under our own. */
export const buttonsOf = (setup) => ({ main: { change: onComputer(setup.kind) }, own: { change: onComputer("own") } });
