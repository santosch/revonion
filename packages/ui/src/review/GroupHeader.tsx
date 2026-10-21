import type { Group } from "@onion-review/schema";
import { groupStats } from "../model/review-model";
import { Markdown } from "../primitives/Markdown";
import { Eyebrow, PageTitle } from "../primitives/Typography";
import { useReview } from "../state/context";
import { plural } from "../util";
import { SinceTag, TriageTag } from "./tags";

const REASON_PREFIX: Record<Group["triage"]["level"], string> = {
  "verified-harmless": "Proven harmless",
  "routine": "Routine, in the AI's judgment",
  "needs-you": "Why it needs you",
};

/** What a group is: where it sits in the review, what it changes, and why it needs you (or not). */
export function GroupHeader({ group, eyebrow }: { group: Group; eyebrow: string }) {
  const { model } = useReview();
  const stats = groupStats(model, group);
  return (
    <header className="or:space-y-3">
      <Eyebrow>{eyebrow}</Eyebrow>
      <PageTitle>{group.title}</PageTitle>
      <div className="or:flex or:flex-wrap or:items-center or:gap-2 or:text-[13px] or:text-muted">
        <TriageTag triage={group.triage} />
        <SinceTag since={group.sinceLastRound} previousRound={model.bundle.round.previous?.number} />
        <span>
          {plural(stats.files, "file")} · <span className="or:font-mono or:text-add">+{stats.additions}</span>{" "}
          <span className="or:font-mono or:text-del">−{stats.deletions}</span>
        </span>
      </div>
      <Markdown className="or:text-[15px] or:leading-relaxed">{group.summary}</Markdown>
      <p className="or:text-[13px] or:text-muted">
        {REASON_PREFIX[group.triage.level]}: {group.triage.reason}
      </p>
    </header>
  );
}
