import { BookOpen, Boxes, CircleCheck, Code, ListChecks, ShieldCheck } from "lucide-react";
import { LayoutGroup, motion } from "motion/react";
import { useEffect, useId, useRef } from "react";
import { findAnswer, isAnswered } from "../model/answers";
import { sidebarLines, stepKey, stepLabel, type Step } from "../model/path";
import { groupStats } from "../model/review-model";
import { GLIDE } from "../primitives/motion";
import { KIND_ICON } from "../review/kind-icons";
import { VisitStatus } from "../review/VisitStatus";
import { useReview } from "../state/context";
import { cx, plural } from "../util";

// The whole review as one list, in the order it is walked. Top-level rows are the big picture,
// the structure, each group, the proven-harmless page and the submit page; the row you're in
// opens its pages (a group's decisions and its details, and under the details the decisions about
// its code). Small headings between the groups give orientation: one "Groups" heading, or the
// sections of a PR with many groups. The current page's row is lighter, and that highlight glides
// along as you move.

const TRIAGE_BORDER = {
  "verified-harmless": "or:bg-harmless",
  "routine": "or:bg-routine",
  "trivial": "or:bg-trivial",
  "needs-you": "or:bg-needs",
} as const;

/** How far in a row is indented, by its depth. */
const INDENT = ["or:pl-5", "or:pl-11", "or:pl-[4.25rem]"] as const;

function StepIcon({ step }: { step: Step }) {
  const { model, answers } = useReview();
  const size = "or:size-4";
  switch (step.kind) {
    case "big-picture":
      return <BookOpen className={cx(size, "or:text-subtle")} aria-hidden />;
    case "structure":
      return <Boxes className={cx(size, "or:text-subtle")} aria-hidden />;
    case "details":
      return <Code className={cx(size, "or:text-subtle")} aria-hidden />;
    case "harmless":
      return <ShieldCheck className={cx(size, "or:text-subtle")} aria-hidden />;
    case "summary":
      return <ListChecks className={cx(size, "or:text-subtle")} aria-hidden />;
    case "group":
      return <VisitStatus groupId={step.groupId} />;
    case "decision": {
      const question = model.questionById.get(step.questionId);
      if (!question) return null;
      if (isAnswered(findAnswer(answers, question.id))) {
        return <CircleCheck className={cx(size, "or:text-approve-text")} aria-label="answered" />;
      }
      const Icon = KIND_ICON[question.kind];
      return <Icon className={cx(size, "or:text-subtle")} aria-hidden />;
    }
  }
}

/** The lighter background of the current row; it glides to the next one. */
function Selection() {
  return <motion.span layoutId="nav-selection" transition={GLIDE} className="or:absolute or:inset-0 or:bg-surface" />;
}

/** A group's size, in fixed columns so the numbers line up from row to row. */
function GroupSize({ groupId }: { groupId: string }) {
  const { model } = useReview();
  const group = model.groupById.get(groupId);
  if (!group) return null;
  const stats = groupStats(model, group);
  return (
    <span className="or:grid or:grid-cols-[1fr_5ch_5ch] or:items-baseline or:text-[11.5px] or:text-subtle">
      <span className="or:truncate">{plural(stats.files, "file")}</span>
      <span className="or:text-right or:font-mono or:text-add or:tabular-nums">+{stats.additions}</span>
      <span className="or:text-right or:font-mono or:text-del or:tabular-nums">−{stats.deletions}</span>
    </span>
  );
}

function Heading({ children }: { children: string }) {
  return (
    <li
      aria-hidden
      className="or:px-5 or:pt-5 or:pb-1.5 or:text-[11px] or:font-semibold or:tracking-wider or:text-subtle or:uppercase"
    >
      {children}
    </li>
  );
}

function Row({ step, index, depth }: { step: Step; index: number; depth: number }) {
  const { model, position, go } = useReview();
  const current = index === position.index;
  const group = step.kind === "group" ? model.groupById.get(step.groupId) : undefined;
  const label = stepLabel(model, step);
  return (
    <li className={cx("or:relative", depth === 0 && "or:border-t or:border-line")}>
      {group && (
        <span
          aria-hidden
          className={cx("or:absolute or:inset-y-0 or:left-0 or:z-10 or:w-[3px]", TRIAGE_BORDER[group.triage.level])}
        />
      )}
      {current && <Selection />}
      <button
        type="button"
        onClick={() => go(index)}
        aria-current={current ? "step" : undefined}
        title={label}
        className={cx(
          "or:relative or:grid or:w-full or:grid-cols-[1rem_minmax(0,1fr)] or:items-center or:gap-x-2.5 or:gap-y-0.5 or:pr-5 or:text-left or:transition-colors",
          INDENT[depth] ?? INDENT[2],
          depth === 0 ? "or:py-2.5 or:text-[13px]" : "or:py-1.5 or:text-[12.5px]",
          current ? "or:text-fg" : "or:text-muted or:hover:bg-surface/50 or:hover:text-fg"
        )}
      >
        <span className="or:flex or:justify-center">
          <StepIcon step={step} />
        </span>
        <span className="or:truncate">{label}</span>
        {group && (
          <span className="or:col-start-2">
            <GroupSize groupId={group.id} />
          </span>
        )}
      </button>
    </li>
  );
}

/** The review's pages, in order, with their status: a map of where you are. */
export function PathNav({ width }: { width: number }) {
  const { model, path, position } = useReview();
  const id = useId();
  const nav = useRef<HTMLElement>(null);

  // The current row stays in view as you move.
  useEffect(() => {
    nav.current?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: "nearest" });
  }, [position.index]);

  const lines = sidebarLines(model, path, position.index);

  return (
    <nav
      ref={nav}
      aria-label="Pages of the review"
      style={{ width }}
      className="or:hidden or:shrink-0 or:overflow-y-auto or:border-r or:border-line or:bg-sidebar or:lg:block"
    >
      <LayoutGroup id={id}>
        <ol className="or:border-b or:border-line">
          {lines.map((line) =>
            line.kind === "heading" ? (
              <Heading key={`heading:${line.before}`}>{line.label}</Heading>
            ) : (
              <Row key={stepKey(path[line.index]!)} step={path[line.index]!} index={line.index} depth={line.depth} />
            )
          )}
        </ol>
      </LayoutGroup>
    </nav>
  );
}
