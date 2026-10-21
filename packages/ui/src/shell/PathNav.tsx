import { BookOpen, CircleCheck, Flag, ListChecks } from "lucide-react";
import type { ReactNode } from "react";
import { findAnswer, isAnswered } from "../model/answers";
import { decisionsOn, layerOf, stepKey, stepLabel, type Step } from "../model/path";
import { LAYER_INFO } from "../model/review-model";
import { KIND_ICON } from "../review/kind-icons";
import { TriageDot } from "../review/tags";
import { VisitStatus } from "../review/VisitStatus";
import { useReview } from "../state/context";
import { cx } from "../util";

function StepIcon({ step }: { step: Step }) {
  const { model, answers } = useReview();
  switch (step.kind) {
    case "intro":
      return <BookOpen className="or:size-4 or:shrink-0 or:text-subtle" aria-hidden />;
    case "checkpoint":
      return <Flag className="or:size-4 or:shrink-0 or:text-subtle" aria-hidden />;
    case "summary":
      return <ListChecks className="or:size-4 or:shrink-0 or:text-subtle" aria-hidden />;
    case "group": {
      const group = model.groupById.get(step.groupId);
      if (step.layer === "details") return <VisitStatus groupId={step.groupId} />;
      return group ? <TriageDot triage={group.triage} /> : null;
    }
    case "decision": {
      const question = model.questionById.get(step.questionId);
      if (!question) return null;
      if (isAnswered(findAnswer(answers, question.id)))
        return <CircleCheck className="or:size-4 or:shrink-0 or:text-harmless" aria-label="answered" />;
      const Icon = KIND_ICON[question.kind];
      return <Icon className="or:size-4 or:shrink-0 or:text-subtle" aria-hidden />;
    }
  }
}

function OpenCount({ step }: { step: Step }) {
  const { model, answers } = useReview();
  if (step.kind !== "group") return null;
  const open = decisionsOn(model, step).filter((q) => !isAnswered(findAnswer(answers, q.id))).length;
  return open > 0 ? (
    <span className="or:shrink-0 or:text-xs or:text-subtle or:tabular-nums" title={`${open} open`}>
      {open}
    </span>
  ) : null;
}

function NavItem({
  active,
  onClick,
  icon,
  label,
  extra,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
  extra?: ReactNode;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-current={active ? "step" : undefined}
        className={cx(
          "or:flex or:w-full or:items-center or:gap-2.5 or:rounded-md or:px-2.5 or:py-1.5 or:text-left or:text-[13px]",
          active ? "or:bg-accent-soft or:font-medium or:text-accent" : "or:text-muted or:hover:text-fg"
        )}
      >
        <span className="or:flex or:size-4 or:shrink-0 or:items-center or:justify-center">{icon}</span>
        <span className="or:min-w-0 or:flex-1 or:truncate">{label}</span>
        {extra}
      </button>
    </li>
  );
}

/** The pages of the current layer, in order, with their status: a map of where you are. */
export function PathNav() {
  const { model, path, position, step, go } = useReview();
  const layer = layerOf(step);
  // On the summary, the layers themselves are the map: their first pages, then the summary.
  const steps = path
    .map((s, index) => ({ s, index }))
    .filter(({ s }) => (layer ? layerOf(s) === layer : s.kind === "intro" || s.kind === "summary"));
  return (
    <nav
      aria-label="Pages of this layer"
      className="or:hidden or:w-64 or:shrink-0 or:overflow-y-auto or:border-r or:border-line or:px-3 or:py-5 or:lg:block"
    >
      <p className="or:px-2.5 or:pb-2 or:text-xs or:font-medium or:text-subtle">
        {layer ? `Layer ${LAYER_INFO[layer].number} · ${LAYER_INFO[layer].title}` : "Summary"}
      </p>
      <ol className="or:space-y-0.5">
        {steps.map(({ s, index }) => (
          <NavItem
            key={stepKey(s)}
            active={index === position.index}
            onClick={() => go(index)}
            icon={<StepIcon step={s} />}
            label={!layer && s.kind === "intro" ? LAYER_INFO[s.layer].title : stepLabel(model, s)}
            extra={<OpenCount step={s} />}
          />
        ))}
      </ol>
    </nav>
  );
}
