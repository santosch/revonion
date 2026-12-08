import type { Group } from "@revonion/schema";
import { warningState } from "../model/answers";
import { groupStats } from "../model/review-model";
import { Markdown } from "../primitives/Markdown";
import { PageHeader } from "../primitives/Typography";
import { useReview } from "../state/context";
import { cx, plural } from "../util";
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
  const { model, answers, goToLines } = useReview();
  const stats = groupStats(model, group);
  const warnings = model.warningsByGroup.get(group.id) ?? [];
  const openOnes = warnings.filter((w) => warningState(answers, w) === "open");
  const open = openOnes.length;
  const first = openOnes[0] ?? warnings[0];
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
              onClick={() => goToLines(first.anchor, first.id)}
              data-rv-tip={open > 0 ? "Show the first open one in its code" : "Show the first one in its code"}
              className={cx(
                "rv:underline-offset-2 rv:hover:underline",
                open > 0 ? "rv:text-routine-text" : "rv:text-muted"
              )}
            >
              {plural(warnings.length, "warning")} in the code{open < warnings.length && `, ${open} open`}
            </button>
          </>
        )}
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
