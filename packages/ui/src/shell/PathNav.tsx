import { BookOpen, Boxes, CircleCheck, Flag, ListChecks } from "lucide-react";
import type { ReactNode } from "react";
import { findAnswer, isAnswered } from "../model/answers";
import { decisionsOn, layerOf, stepKey, stepLabel, type Step } from "../model/path";
import { LAYER_INFO } from "../model/review-model";
import { KIND_ICON } from "../review/kind-icons";
import { TRIAGE } from "../review/triage";
import { Dot } from "../primitives/Tag";
import { groupStats } from "../model/review-model";
import { VisitStatus } from "../review/VisitStatus";
import { useReview } from "../state/context";
import { cx, plural } from "../util";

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
      if (step.layer === "details") return <VisitStatus groupId={step.groupId} />;
      return <Boxes className="or:size-4 or:shrink-0 or:text-subtle" aria-hidden />;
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

/** The second line of a group's entry: its triage, at a glance, and how big it is. */
function GroupMeta({ step }: { step: Step }) {
  const { model } = useReview();
  if (step.kind !== "group") return null;
  const group = model.groupById.get(step.groupId);
  if (!group) return null;
  const triage = TRIAGE[group.triage.level];
  const stats = groupStats(model, group);
  return (
    <span
      className="or:flex or:min-w-0 or:items-center or:gap-1.5 or:text-[11.5px] or:font-normal or:text-subtle"
      title={group.triage.reason}
    >
      <Dot tone={triage.tone} />
      <span className="or:shrink-0">{triage.short}</span>
      <span aria-hidden>·</span>
      <span className="or:truncate">
        {plural(stats.files, "file")}{" "}
        <span className="or:font-mono">
          <span className="or:text-add">+{stats.additions}</span>{" "}
          <span className="or:text-del">−{stats.deletions}</span>
        </span>
      </span>
    </span>
  );
}

function NavItem({
  state,
  onClick,
  icon,
  label,
  extra,
  meta,
  divider = false,
  children,
}: {
  /** "current" is the page you're on; "parent" is the current page when its decisions are listed below it. */
  state: "current" | "parent" | "other";
  onClick: () => void;
  icon: ReactNode;
  label: string;
  extra?: ReactNode;
  /** A second, smaller line under the label. */
  meta?: ReactNode;
  /** A hairline above the entry, between groups. */
  divider?: boolean;
  children?: ReactNode;
}) {
  return (
    <li className={cx(divider && "or:mt-1 or:border-t or:border-line or:pt-1")}>
      <button
        type="button"
        onClick={onClick}
        aria-current={state === "other" ? undefined : "step"}
        className={cx(
          "or:flex or:w-full or:gap-2.5 or:rounded-md or:px-2.5 or:py-1.5 or:text-left or:text-[13px]",
          meta !== undefined ? "or:items-start" : "or:items-center",
          state === "current" && "or:bg-accent-soft or:font-medium or:text-accent",
          state === "parent" && "or:font-medium or:text-fg",
          state === "other" && "or:text-muted or:hover:text-fg"
        )}
      >
        <span
          className={cx(
            "or:flex or:size-4 or:shrink-0 or:items-center or:justify-center",
            meta !== undefined && "or:mt-0.5"
          )}
        >
          {icon}
        </span>
        <span className="or:min-w-0 or:flex-1">
          <span className="or:block or:truncate">{label}</span>
          {meta}
        </span>
        {extra}
      </button>
      {children}
    </li>
  );
}

/** The decisions of the current group, under it in the map: answered or not, and which is showing. */
function DecisionItems() {
  const { decisions, position, answers, go } = useReview();
  return (
    <ol
      aria-label="Decisions on this page"
      className="or:mt-0.5 or:ml-[1.125rem] or:space-y-0.5 or:border-l or:border-line or:pl-2"
    >
      {decisions.map((question, i) => {
        const answered = isAnswered(findAnswer(answers, question.id));
        const Icon = KIND_ICON[question.kind];
        const current = i === position.card;
        return (
          <li key={question.id}>
            <button
              type="button"
              onClick={() => go(position.index, i)}
              aria-current={current ? "step" : undefined}
              className={cx(
                "or:flex or:w-full or:items-center or:gap-2 or:rounded-md or:px-2 or:py-1 or:text-left or:text-[12.5px]",
                current ? "or:bg-accent-soft or:font-medium or:text-accent" : "or:text-muted or:hover:text-fg"
              )}
            >
              {answered ? (
                <CircleCheck className="or:size-3.5 or:shrink-0 or:text-harmless" aria-label="answered" />
              ) : (
                <Icon className="or:size-3.5 or:shrink-0 or:text-subtle" aria-hidden />
              )}
              <span className="or:min-w-0 or:flex-1 or:truncate">{question.title}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The pages of the current layer, in order, with their status: a map of where you are. The
 * current group opens up to list its decisions.
 */
export function PathNav() {
  const { model, path, position, step, decisions, go } = useReview();
  const layer = layerOf(step);
  // On the summary, the layers themselves are the map: their first pages, then the summary.
  const steps = path
    .map((s, index) => ({ s, index }))
    .filter(({ s }) => (layer ? layerOf(s) === layer : s.kind === "intro" || s.kind === "summary"));
  const expanded = step.kind === "group" && decisions.length > 0;
  return (
    <nav
      aria-label="Pages of this layer"
      className="or:hidden or:w-64 or:shrink-0 or:overflow-y-auto or:border-r or:border-line or:px-3 or:py-5 or:lg:block"
    >
      <header className="or:space-y-0.5 or:px-2.5 or:pb-4">
        <p className="or:text-[11px] or:font-medium or:tracking-wide or:text-accent or:uppercase">
          {layer ? `Layer ${LAYER_INFO[layer].number} of 3` : "The review"}
        </p>
        <h2 className="or:text-base or:font-semibold or:tracking-tight">
          {layer ? LAYER_INFO[layer].title : "Summary"}
        </h2>
      </header>
      <ol className="or:space-y-0.5">
        {steps.map(({ s, index }, i) => {
          const isCurrent = index === position.index;
          return (
            <NavItem
              key={stepKey(s)}
              state={isCurrent ? (expanded ? "parent" : "current") : "other"}
              onClick={() => go(index)}
              icon={<StepIcon step={s} />}
              label={!layer && s.kind === "intro" ? LAYER_INFO[s.layer].title : stepLabel(model, s)}
              extra={isCurrent && expanded ? undefined : <OpenCount step={s} />}
              meta={s.kind === "group" ? <GroupMeta step={s} /> : undefined}
              divider={s.kind === "group" && steps[i - 1]?.s.kind === "group"}
            >
              {isCurrent && expanded && <DecisionItems />}
            </NavItem>
          );
        })}
      </ol>
    </nav>
  );
}
