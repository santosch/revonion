import type { PrListing, Reviewer, ReviewerState } from "@revonion/schema";
import { Check, CircleCheck, CircleX, GitMerge, LoaderCircle, MessageSquare, Minus, X } from "lucide-react";
import { cx } from "../util";
import { Avatar } from "./Avatar";

// What GitHub shows about a PR at a glance, the same in the app's lists and the review's top bar:
// its reviewers and where they stand, its CI checks, whether it merges.

/** Each review state's badge; those still asked to review show faded, without one. */
const STATE: Record<ReviewerState, { label: string; icon: typeof Check | null; badge: string }> = {
  "approved": { label: "approved", icon: Check, badge: "rv:bg-approve rv:text-white" },
  "changes-requested": { label: "asked for changes", icon: X, badge: "rv:bg-needs rv:text-white" },
  "commented": { label: "commented", icon: MessageSquare, badge: "rv:bg-muted rv:text-canvas" },
  "dismissed": { label: "review dismissed", icon: Minus, badge: "rv:bg-subtle rv:text-canvas" },
  "requested": { label: "not reviewed yet", icon: null, badge: "" },
};

/** How many reviewers show before "+n". */
const SHOWN = 5;

/** A PR's reviewers as small avatars, each with a badge for where they stand. */
export function Reviewers({ reviewers }: { reviewers: Reviewer[] }) {
  if (reviewers.length === 0) return null;
  const name = (r: Reviewer) => ("login" in r.who ? r.who.login : r.who.team);
  const label = reviewers.map((r) => `${name(r)} ${STATE[r.state].label}`).join(", ");
  return (
    <span className="rv:flex rv:items-center rv:gap-1.5" data-rv-tip={label} aria-label={`Reviewers: ${label}`}>
      {reviewers.slice(0, SHOWN).map((reviewer) => {
        const { icon: Icon, badge } = STATE[reviewer.state];
        return (
          <span key={name(reviewer)} className={Icon ? "rv:relative" : "rv:relative rv:opacity-55"}>
            <Avatar who={reviewer.who} size={20} />
            {Icon && (
              <span
                className={`rv:absolute rv:-right-1 rv:-bottom-1 rv:flex rv:size-3 rv:items-center rv:justify-center rv:rounded-full rv:ring-2 rv:ring-canvas ${badge}`}
              >
                <Icon className="rv:size-2" strokeWidth={3.5} aria-hidden />
              </span>
            )}
          </span>
        );
      })}
      {reviewers.length > SHOWN && <span className="rv:text-[12px] rv:text-muted">+{reviewers.length - SHOWN}</span>}
    </span>
  );
}

const CHECKS = {
  success: { icon: CircleCheck, label: "Checks pass", tone: "rv:text-approve-text" },
  failure: { icon: CircleX, label: "Checks fail", tone: "rv:text-needs-text" },
  pending: { icon: LoaderCircle, label: "Checks running", tone: "rv:text-routine-text rv:animate-spin" },
} as const;

/**
 * The PR's state on GitHub at a glance: whether it merges, and CI. `aligned`, in a list, each has
 * its place whether it shows or not, so they line up from row to row.
 */
export function PrSignals({
  listing,
  aligned = false,
}: {
  listing: Pick<PrListing, "checks" | "mergeable">;
  aligned?: boolean;
}) {
  const checks = listing.checks ? CHECKS[listing.checks] : null;
  const conflicts = listing.mergeable === "conflicting";
  return (
    <span className="rv:flex rv:shrink-0 rv:items-center rv:gap-2.5">
      {(conflicts || aligned) && (
        <span
          className={cx(
            "rv:inline-flex rv:items-center rv:gap-1 rv:text-[12px] rv:text-needs-text",
            aligned && "rv:w-[4.75rem] rv:justify-end",
            !conflicts && "rv:invisible"
          )}
          data-rv-tip={conflicts ? "It has merge conflicts" : undefined}
          aria-hidden={!conflicts}
        >
          <GitMerge className="rv:size-3.5" aria-hidden />
          Conflicts
        </span>
      )}
      {checks ? (
        <span role="img" data-rv-tip={checks.label} aria-label={checks.label} className="rv:flex">
          <checks.icon className={cx("rv:size-4", checks.tone)} aria-hidden />
        </span>
      ) : (
        aligned && <span className="rv:size-4" aria-hidden />
      )}
    </span>
  );
}

/** "Draft", "Merged" or "Closed", when the PR is one of those. */
export function PrStateTag({ state, draft }: { state?: PrListing["state"] | undefined; draft?: boolean | undefined }) {
  const label = state === "merged" ? "Merged" : state === "closed" ? "Closed" : draft ? "Draft" : null;
  if (!label) return null;
  return (
    <span className="rv:shrink-0 rv:rounded rv:px-1.5 rv:py-px rv:text-[11px] rv:text-muted rv:ring-1 rv:ring-line-strong">
      {label}
    </span>
  );
}
