import { BookOpen, Boxes, CircleCheck, Flag, ListChecks } from "lucide-react";
import { LayoutGroup, motion } from "motion/react";
import { useEffect, useId, useRef } from "react";
import { findAnswer, isAnswered } from "../model/answers";
import { groupDecisionSteps, groupOf, layerOf, stepKey, stepLabel, type Step } from "../model/path";
import { groupStats, LAYER_INFO } from "../model/review-model";
import { GLIDE } from "../primitives/motion";
import { KIND_ICON } from "../review/kind-icons";
import { VisitStatus } from "../review/VisitStatus";
import { useReview } from "../state/context";
import { cx, plural } from "../util";

// The map of the current layer: one row per page, edge to edge, separated by hairlines. The
// current page's row is lighter, and that highlight glides along as you move. Groups carry their
// triage as a coloured left border and their size in columns that line up from row to row; the
// group you're in lists its decision pages under it.

const TRIAGE_BORDER = {
  "verified-harmless": "or:bg-harmless",
  "routine": "or:bg-routine",
  "needs-you": "or:bg-needs",
} as const;

function StepIcon({ step, small = false }: { step: Step; small?: boolean }) {
  const { model, answers } = useReview();
  const size = small ? "or:size-3.5" : "or:size-4";
  switch (step.kind) {
    case "intro":
      return <BookOpen className={cx(size, "or:text-subtle")} aria-hidden />;
    case "checkpoint":
      return <Flag className={cx(size, "or:text-subtle")} aria-hidden />;
    case "summary":
      return <ListChecks className={cx(size, "or:text-subtle")} aria-hidden />;
    case "group":
      return step.layer === "details" ? (
        <VisitStatus groupId={step.groupId} />
      ) : (
        <Boxes className={cx(size, "or:text-subtle")} aria-hidden />
      );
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

/** A group's size in fixed columns, so the numbers line up from row to row. */
function GroupSize({ step }: { step: Extract<Step, { kind: "group" }> }) {
  const { model, path, answers } = useReview();
  const group = model.groupById.get(step.groupId);
  if (!group) return null;
  const stats = groupStats(model, group);
  const open = groupDecisionSteps(path, step.groupId, step.layer).filter(
    ({ step: s }) => s.kind === "decision" && !isAnswered(findAnswer(answers, s.questionId))
  ).length;
  return (
    <span className="or:grid or:grid-cols-[1fr_5ch_5ch] or:items-baseline or:text-[11.5px] or:text-subtle">
      <span className="or:truncate">
        {plural(stats.files, "file")}
        {open > 0 && <span className="or:text-muted"> · {open} open</span>}
      </span>
      <span className="or:text-right or:font-mono or:text-add or:tabular-nums">+{stats.additions}</span>
      <span className="or:text-right or:font-mono or:text-del or:tabular-nums">−{stats.deletions}</span>
    </span>
  );
}

/** A decision page of the group you're in, indented under the group. */
function DecisionRow({ step, index }: { step: Step; index: number }) {
  const { model, position, go } = useReview();
  const current = index === position.index;
  return (
    <li className="or:relative">
      {current && <Selection />}
      <button
        type="button"
        onClick={() => go(index)}
        aria-current={current ? "step" : undefined}
        className={cx(
          "or:relative or:flex or:w-full or:items-center or:gap-2 or:py-1.5 or:pr-5 or:pl-12 or:text-left or:text-[12.5px] or:transition-colors",
          current ? "or:text-accent" : "or:text-muted or:transition-colors or:hover:bg-surface/50 or:hover:text-fg"
        )}
      >
        <span className="or:flex or:shrink-0">
          <StepIcon step={step} small />
        </span>
        <span className="or:min-w-0 or:flex-1 or:truncate">{stepLabel(model, step)}</span>
      </button>
    </li>
  );
}

function Row({ step, index }: { step: Step; index: number }) {
  const { model, path, position, go, step: currentStep } = useReview();
  const layer = layerOf(currentStep);
  const current = index === position.index;
  const group = step.kind === "group" ? model.groupById.get(step.groupId) : undefined;
  const label = !layer && step.kind === "intro" ? LAYER_INFO[step.layer].title : stepLabel(model, step);
  // The group you're in (on its page or one of its decisions) shows its decision pages.
  const decisionSteps =
    step.kind === "group" && groupOf(currentStep) === step.groupId
      ? groupDecisionSteps(path, step.groupId, step.layer)
      : [];
  return (
    <li className="or:relative or:border-b or:border-line">
      {group && (
        <span
          aria-hidden
          className={cx("or:absolute or:inset-y-0 or:left-0 or:z-10 or:w-[3px]", TRIAGE_BORDER[group.triage.level])}
        />
      )}
      <div className="or:relative">
        {current && <Selection />}
        <button
          type="button"
          onClick={() => go(index)}
          aria-current={current ? "step" : undefined}
          title={group ? `${label} (${group.triage.reason})` : label}
          className={cx(
            "or:relative or:grid or:w-full or:grid-cols-[1rem_minmax(0,1fr)] or:items-center or:gap-x-2.5 or:gap-y-0.5 or:px-5 or:py-2.5 or:text-left or:text-[13px] or:transition-colors",
            current ? "or:text-fg" : "or:text-muted or:transition-colors or:hover:bg-surface/50 or:hover:text-fg"
          )}
        >
          <span className="or:flex or:justify-center">
            <StepIcon step={step} />
          </span>
          <span className="or:truncate">{label}</span>
          {step.kind === "group" && (
            <span className="or:col-start-2">
              <GroupSize step={step} />
            </span>
          )}
        </button>
      </div>
      {decisionSteps.length > 0 && (
        <ol aria-label="Decisions in this group" className="or:relative or:pb-1.5">
          {decisionSteps.map(({ step: s, index: i }) => (
            <DecisionRow key={stepKey(s)} step={s} index={i} />
          ))}
        </ol>
      )}
    </li>
  );
}

/** The pages of the current layer, in order, with their status: a map of where you are. */
export function PathNav() {
  const { path, step, position } = useReview();
  const id = useId();
  const nav = useRef<HTMLElement>(null);

  // The current row stays in view as you move.
  useEffect(() => {
    nav.current?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: "nearest" });
  }, [position.index]);
  const layer = layerOf(step);
  // A group's decisions appear under the group, not as rows of their own. On the summary, the
  // layers themselves are the map: their first pages, then the summary.
  const steps = path
    .map((s, index) => ({ s, index }))
    .filter(({ s }) =>
      layer ? layerOf(s) === layer && !(s.kind === "decision" && s.groupId) : s.kind === "intro" || s.kind === "summary"
    );
  return (
    <nav
      ref={nav}
      aria-label="Pages of this layer"
      className="or:hidden or:w-72 or:shrink-0 or:overflow-y-auto or:border-r or:border-line or:bg-sidebar or:lg:block"
    >
      <header className="or:space-y-0.5 or:px-5 or:pt-6 or:pb-4">
        <p className="or:text-[11px] or:font-semibold or:tracking-wider or:text-accent or:uppercase">
          {layer ? `Layer ${LAYER_INFO[layer].number} of 3` : "The review"}
        </p>
        <h2 className="or:text-lg or:font-semibold or:tracking-tight">{layer ? LAYER_INFO[layer].title : "Submit"}</h2>
      </header>
      <LayoutGroup id={id}>
        <ol className="or:border-t or:border-line">
          {steps.map(({ s, index }) => (
            <Row key={stepKey(s)} step={s} index={index} />
          ))}
        </ol>
      </LayoutGroup>
    </nav>
  );
}
