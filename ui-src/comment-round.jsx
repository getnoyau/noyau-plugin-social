// When the comments run, what the last round gave, and starting one now. Everything shown comes from Noyau's server.
import { lastRoundText, momentText } from "./comment-setup.js";
import { Button, Icon } from "./ui.jsx";

export function RoundLine({ round, isPaused, busy, onStart, onOpen }) {
  if (!round) return null;
  const title = round.open ? "Round in progress" : round.isStarting ? "A round is starting"
    : round.nextAt ? `Next round: ${momentText(round.nextAt)}`
    : isPaused ? "No round while comments are paused" : round.isScheduleOff ? "The daily round is switched off" : "No round is planned";
  return <div className="cmt-round" data-testid="cmt-round">
    <div className="cmt-round-text">
      <p className="cmt-round-title"><Icon name="clock" />{title}</p>
      <p className="cmt-meta-line">
        {round.last ? `Last round: ${momentText(round.last.endedAt)}, ${lastRoundText(round.last)}.` : "No round has finished yet."}
        {round.lastError ? ` The one planned ${momentText(round.lastError.at)} did not run: ${round.lastError.message}` : ""}
      </p>
      {round.asksPermission && <p className="cmt-meta-line cmt-todo-text">The agent of the daily round asks permission before it acts: with nobody there to answer, the round waits.</p>}
    </div>
    <div className="actions">
      {round.open?.sessionId && <Button kind="ghost" onClick={() => onOpen("conversation")}>Open its conversation</Button>}
      <Button kind="ghost" onClick={() => onOpen("schedule")}>Change the time</Button>
      <Button busy={busy} disabled={!round.canStart} onClick={onStart} aria-describedby={round.canStart ? undefined : "cmt-round-why"} data-testid="cmt-round-now">Start a round now</Button>
    </div>
    {!round.canStart && <p id="cmt-round-why" className="cmt-meta-line cmt-round-why">{round.message}</p>}
  </div>;
}
