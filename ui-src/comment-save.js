// What a row saves around Noyau's window. The window saves only the kinds it shows: an automatic one that is on, or a manual one asked alone.
const NEEDS_CONSENT = new Set(["auto", "browser", "browserAuto"]);
export const needsConsent = (mode) => NEEDS_CONSENT.has(mode);

/** The kinds the window did not take: switched off or sent by hand, and changed here. Null when nothing is left to save. */
export function leftToSave(network, draft) {
  const others = { isOn: draft.isOn, ...(draft.isOn ? { dailyMax: Number(draft.dailyMax) } : {}) };
  const own = { ownAnswersOn: draft.ownAnswersOn, ...(draft.ownAnswersOn ? { ownDailyMax: Number(draft.ownDailyMax) } : {}) };
  const isChanged = (part) => Object.entries(part).some(([name, value]) => value !== network[name]);
  const isAutomatic = (isOn, mode) => isOn && needsConsent(mode);
  const isOwnInWindow = isAutomatic(draft.ownAnswersOn, network.ownMode);
  const left = {
    // Comments that are on, even by hand, are in the window when the answers are not.
    ...(!isAutomatic(draft.isOn, network.mode) && !(draft.isOn && !isOwnInWindow) && isChanged(others) ? others : {}),
    ...(network.ownModes?.length > 0 && !isOwnInWindow && isChanged(own) ? own : {}),
  };
  return Object.keys(left).length ? left : null;
}
