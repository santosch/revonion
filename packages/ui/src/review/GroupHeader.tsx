import type { Group } from "@revonion/schema";
import { warningState } from "../model/answers";
import { groupStats } from "../model/review-model";
import { Markdown } from "../primitives/Markdown";
import { PageHeader } from "../primitives/Typography";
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
  const { model, answers } = useReview();
  const stats = groupStats(model, group);
  const warnings = model.warningsByGroup.get(group.id) ?? [];
  const open = warnings.filter((w) => warningState(answers, w) === "open").length;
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
      <p className="or:text-[13px] or:text-muted">
        {plural(stats.files, "file")} · <span className="or:font-mono or:text-add">+{stats.additions}</span>{" "}
        <span className="or:font-mono or:text-del">−{stats.deletions}</span>
        {warnings.length > 0 && (
          <>
            {" · "}
            <span className={open > 0 ? "or:text-routine-text" : undefined}>
              {plural(warnings.length, "warning")} in the code{open < warnings.length && `, ${open} open`}
            </span>
          </>
        )}
      </p>
      <Markdown className="or:text-[15px] or:leading-relaxed">{group.summary}</Markdown>
      {showReason && group.triage.reason && (
        <p className="or:text-[13px] or:text-muted">
          {REASON_PREFIX[group.triage.level]}: {group.triage.reason}
        </p>
      )}
    </PageHeader>
  );
}
