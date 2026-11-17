import { CircleCheck, Eye, OctagonX } from "lucide-react";
import { useState } from "react";
import { findAnswer, groupVisit } from "../model/answers";
import { Button } from "../primitives/Button";
import { Dialog } from "../primitives/Dialog";
import { StopForm } from "../review/StopForm";
import { useReview } from "../state/context";

/**
 * The one bar at the bottom: back, stop the review, and on. Marking a group as seen is its own
 * button, on every page of the group: moving on alone marks nothing.
 */
export function StepFooter() {
  const { answers, path, position, step, decision, next, previous, seenHere, markSeenAndNext, stop, goToSummary } =
    useReview();
  const [stopping, setStopping] = useState(false);
  const isLast = position.index >= path.length - 1;
  const seenStates = seenHere?.groupIds.map((id) => groupVisit(answers, id)) ?? [];
  const allSeen = seenStates.length > 0 && seenStates.every(Boolean);
  // An answer that says the review can't go on makes stopping the main way forward.
  const chosen = decision?.options.find((o) => o.id === findAnswer(answers, decision.id)?.optionId);
  const stopFirst = Boolean(chosen?.stopsReview) && !answers.stop;

  return (
    <footer className="or:flex or:h-14 or:shrink-0 or:items-center or:gap-3 or:border-t or:border-line or:px-4">
      <Button variant="quiet" onClick={previous} disabled={position.index === 0} shortcut="←">
        Back
      </Button>
      {step.kind !== "summary" &&
        (answers.stop ? (
          <Button variant="quiet" onClick={goToSummary} icon={<OctagonX className="or:size-4" aria-hidden />}>
            Stopped: to submit
          </Button>
        ) : (
          <Button
            variant={stopFirst ? "danger" : "quiet"}
            onClick={() => setStopping(true)}
            icon={<OctagonX className="or:size-4" aria-hidden />}
          >
            Stop
          </Button>
        ))}
      <span className="or:ml-auto" />
      {seenHere &&
        (allSeen ? (
          <span className="or:inline-flex or:items-center or:gap-1.5 or:text-[13px] or:text-approve-text">
            {seenHere.state === "reviewed" ? (
              <CircleCheck className="or:size-4" aria-hidden />
            ) : (
              <Eye className="or:size-4" aria-hidden />
            )}
            {seenHere.state === "reviewed" ? "Reviewed" : "Skimmed"}
          </span>
        ) : (
          <Button onClick={markSeenAndNext} shortcut={seenHere.state === "reviewed" ? "r" : "s"}>
            {seenHere.state === "reviewed" ? "Reviewed, next" : "Skimmed, next"}
          </Button>
        ))}
      <Button variant={stopFirst ? "secondary" : "primary"} onClick={next} disabled={isLast} shortcut="→">
        Next
      </Button>
      <Dialog open={stopping} onClose={() => setStopping(false)} title="Stop the review here">
        <StopForm
          onCancel={() => setStopping(false)}
          onStop={(note) => {
            setStopping(false);
            stop(note);
          }}
        />
      </Dialog>
    </footer>
  );
}
