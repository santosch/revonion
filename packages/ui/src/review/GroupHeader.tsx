import type { Group } from "@revonion/schema";
import { warningState } from "../model/answers";
import { groupStats } from "../model/review-model";
import { Markdown } from "../primitives/Markdown";
import { PageHeader } from "../primitives/Typography";
import { useShallow } from "zustand/react/shallow";
import { useReview } from "../state/context";
import { plural } from "../util";
import { SinceTag, TriageTag } from "./tags";

const REASON_PREFIX: Record<Group["triage"]["level"], string> = {
  "verified-harmless": "Proven harmless",
  "routine": "Routine, in the AI's judgment",
  "trivial": "Trivial, in the AI's judgment",
  "needs-you": "Why it needs you",
};

/**
 * What a group is: its size, what it changes, and why it needs you (or not). The reason is left
 * out when the group's decisions follow, since their titles say it.
 */
export function GroupHeader({ group, showReason }: { group: Group; showReason: boolean }) {
  const model = useReview((s) => s.model);
  const goToLines = useReview((s) => s.goToLines);
  const stats = groupStats(model, group);
  const warnings = model.warningsByGroup.get(group.id) ?? [];
  const openOnes = useReview(useShallow((s) => warnings.filter((w) => warningState(s.answers, w) === "open")));
  const open = openOnes.length;
  // Only an open warning shows in full, where the page can scroll to it.
  const first = openOnes[0];
  return (
    <PageHeader
      title={group.title}
      tags={
        <>
          <SinceTag since={group.sinceLastRound} previousRound={model.bundle.round.previous?.number} />
          <TriageTag triage={group.triage} />
        </>
      }
    >
      <p className="rv:text-[13px] rv:text-muted">
        {plural(stats.files, "file")} · <span className="rv:font-mono rv:text-add">+{stats.additions}</span>{" "}
        <span className="rv:font-mono rv:text-del">−{stats.deletions}</span>
        {first && (
          <>
            {" · "}
            <button
              type="button"
              onClick={() => goToLines(first.anchor, first.id, group.id)}
              data-rv-tip="Show the first open one in its code"
              className="rv:text-routine-text rv:underline-offset-2 rv:hover:underline"
            >
              {plural(warnings.length, "warning")} in the code{open < warnings.length && `, ${open} open`}
            </button>
          </>
        )}
        {!first && warnings.length > 0 && <> · {plural(warnings.length, "warning")} in the code, all handled</>}
      </p>
      <Markdown className="rv:text-[15px] rv:leading-relaxed">{group.summary}</Markdown>
      {showReason && group.triage.reason && (
        <p className="rv:text-[13px] rv:text-muted">
          {REASON_PREFIX[group.triage.level]}: {group.triage.reason}
        </p>
      )}
    </PageHeader>
  );
}
