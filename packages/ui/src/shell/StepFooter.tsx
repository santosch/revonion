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
  const answers = useReview((s) => s.answers);
  const path = useReview((s) => s.path);
  const position = useReview((s) => s.position);
  const step = useReview((s) => s.step);
  const decision = useReview((s) => s.decision);
  const next = useReview((s) => s.next);
  const previous = useReview((s) => s.previous);
  const seenHere = useReview((s) => s.seenHere);
  const markSeenAndNext = useReview((s) => s.markSeenAndNext);
  const stop = useReview((s) => s.stop);
  const goToSummary = useReview((s) => s.goToSummary);
  const [stopping, setStopping] = useState(false);
  const isLast = position.index >= path.length - 1;
  const seenStates = seenHere?.groupIds.map((id) => groupVisit(answers, id)) ?? [];
  const allSeen = seenStates.length > 0 && seenStates.every(Boolean);
  // An answer that says the review can't go on makes stopping the main way forward.
  const chosen = decision?.options.find((o) => o.id === findAnswer(answers, decision.id)?.optionId);
  const stopFirst = Boolean(chosen?.stopsReview) && !answers.stop;

  return (
    <footer className="rv:flex rv:h-14 rv:shrink-0 rv:items-center rv:gap-3 rv:border-t rv:border-line rv:px-4">
      <Button onClick={previous} disabled={position.index === 0} shortcut="←">
        Back
      </Button>
      {step.kind !== "summary" &&
        (answers.stop ? (
          <Button onClick={goToSummary} icon={<OctagonX className="rv:size-4" aria-hidden />}>
            Stopped: to submit
          </Button>
        ) : (
          <Button
            variant={stopFirst ? "danger" : "secondary"}
            onClick={() => setStopping(true)}
            icon={<OctagonX className="rv:size-4" aria-hidden />}
          >
            Stop
          </Button>
        ))}
      <span className="rv:ml-auto" />
      {seenHere &&
        (allSeen ? (
          <span className="rv:inline-flex rv:items-center rv:gap-1.5 rv:text-[13px] rv:text-approve-text">
            {seenHere.state === "reviewed" ? (
              <CircleCheck className="rv:size-4" aria-hidden />
            ) : (
              <Eye className="rv:size-4" aria-hidden />
            )}
            {seenHere.state === "reviewed" ? "Reviewed" : "Skimmed"}
          </span>
        ) : (
          <Button onClick={markSeenAndNext} shortcut={seenHere.state === "reviewed" ? "r" : "s"}>
            {seenHere.state === "reviewed" ? "Reviewed, next" : "Skimmed, next"}
          </Button>
        ))}
      {/* The submit page is the last: nothing comes after it, so there is no Next. */}
      {!isLast && (
        <Button variant={stopFirst ? "secondary" : "primary"} onClick={next} shortcut="→">
          Next
        </Button>
      )}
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
