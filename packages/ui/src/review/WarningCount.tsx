import type { Warning } from "@revonion/schema";
import { TriangleAlert } from "lucide-react";
import { warningState } from "../model/answers";
import { useReview } from "../state/context";
import { cx, plural } from "../util";

// Where a group's warnings are, while their code is folded: a count after a file's name and after
// each entry of its structure whose lines they are on. Yellow while one is open, grey once all are
// dismissed or commented on.

export function WarningCount({ warnings }: { warnings: Warning[] }) {
  const { answers } = useReview();
  if (warnings.length === 0) return null;
  const open = warnings.filter((w) => warningState(answers, w) === "open").length;
  const text =
    open > 0
      ? `${plural(open, "open warning")} here`
      : `${plural(warnings.length, "warning")} here, ${warnings.length === 1 ? "handled" : "all handled"}`;
  return (
    <span
      data-rv-tip={text}
      className={cx(
        "rv:inline-flex rv:shrink-0 rv:items-center rv:gap-1 rv:self-center rv:rounded-full rv:px-1.5 rv:py-px rv:font-sans rv:text-[11px] rv:font-semibold rv:tabular-nums",
        open > 0 ? "rv:bg-routine-soft rv:text-routine-text" : "rv:bg-sunken rv:text-muted"
      )}
    >
      <TriangleAlert className="rv:size-3" aria-hidden />
      <span aria-hidden>{open > 0 ? open : warnings.length}</span>
      <span className="rv:sr-only">{text}</span>
    </span>
  );
}
