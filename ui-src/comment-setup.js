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
  chromeMissing: "Chrome not connected", neverChecked: "Not checked yet", checkOld: "Last check too old", signedOut: "Signed out in Chrome", otherAccount: "Another account is signed in",
  unreadable: "Account could not be read", apiMissing: "Official API not connected", writeMissing: "No permission to write", apiExpired: "Permission expired",
  apiOtherAccount: "API of another account", notStarted: "Comments not started", signedIn: "Signed in", switches: "Noyau switches account", apiConnected: "Official API", byHand: "You post each one",
  linksUnread: "Needs Noyau for Chrome", answersUnread: "Cannot be read on this computer", screenUndecided: "Computer control not decided yet", ownPostsUnread: "Own posts could not be read",
  refusedPause: "Resting after a refusal", refusedTwice: "Refused twice", retryLater: "Waiting for the site", paused: "Comments paused",
};
export const reasonOf = (setup) => REASONS[setup?.code] || "";

// Comments on others' posts speak for the network. When its answers have something of their own to say, they say it after.
export const ownSetupOf = (setup) => (setup?.kind === "others" && ["todo", "paused"].includes(setup.kinds?.own?.state) ? setup.kinds.own : null);
export function ownNote(setup) {
  const own = ownSetupOf(setup);
  if (!own || own.code === setup.code) return "";
  if (own.code === "apiMissing") return "Answers: not available yet";
  const reason = reasonOf(own) || STATES[own.state].label;
  return `Answers: ${reason[0].toLowerCase()}${reason.slice(1)}`;
}

export const ACTIONS = {
  check: "Check setup", signIn: "Sign in", connect: "Connect API", useComputer: "Use my computer instead", resume: "Resume", account: "Connect", byHand: "Answer by hand", chrome: "Connect Chrome", allowScreen: "Allow computer control",
};

const WAYS = { screen: "Computer control", extension: "Noyau for Chrome" };
const SCREEN_NOTES = {
  on: "Noyau reads and types on the real screen. The computer must be unlocked and not in use meanwhile.",
  undecided: "Comments use the mouse and the screen of your computer. Noyau asks you once for this project.",
  projectOff: "Computer control is turned off for this project.",
  off: "Computer control is turned off in the settings of Noyau.",
  unavailable: "Computer control is not available for this project on this computer.",
};
/** How Noyau reaches Chrome now, and why; null on a Noyau that does not say it. */
export function wayOf({ chromeWay, screenState } = {}) {
  if (!Object.hasOwn(SCREEN_NOTES, screenState || "")) return null;
  const title = screenState === "undecided" ? "Computer control is not decided yet" : WAYS[chromeWay] ? `Used now: ${WAYS[chromeWay]}` : "Chrome is not connected";
  return { title, note: SCREEN_NOTES[screenState] };
}

export const hasAccount = (network, candidates = []) => Boolean(network.handle) || candidates.length > 0;
const isOn = (network) => Boolean(network.isOn || network.ownAnswersOn);

// Account and switched on, then account only, then none. The order inside each group is Noyau's.
export function sortNetworks(networks, accountOptions = {}) {
  const rank = (network) => (!hasAccount(network, accountOptions[network.id]) ? 2 : isOn(network) ? 0 : 1);
  return networks.map((network, index) => ({ network, index, rank: rank(network) })).sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ network, rank: group }) => ({ ...network, hasAccount: group < 2 }));
}

// An older Noyau does not check anything: On or Off is all that can be said.
export const setupOf = (network) => network.setup || { state: isOn(network) ? "unknown" : "off", code: null, action: network.blocked ? "resume" : null, message: "" };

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

const onComputer = (kind) => (kind === "own" ? { ownMode: "browserAuto", ownAnswersOn: true } : { mode: "browserAuto", isOn: true });
/** What "Use my computer instead" asks for: each button speaks for its own line, comments on others' posts or answers under our own. */
export const buttonsOf = (setup) => ({ main: { change: onComputer(setup.kind) }, own: { change: onComputer("own") } });
