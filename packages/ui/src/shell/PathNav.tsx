import { BookOpen, Boxes, CircleCheck, Code, ListChecks, ShieldCheck } from "lucide-react";
import type { Group } from "@revonion/schema";
import { LayoutGroup, motion } from "motion/react";
import { useEffect, useId, useRef } from "react";
import { findAnswer, isAnswered } from "../model/answers";
import { sidebarLines, stepKey, stepLabel, waitsAsHarmless, walkedGroups, type Step } from "../model/path";
import { groupStats } from "../model/review-model";
import { GLIDE } from "../primitives/motion";
import { KIND_ICON } from "../review/kind-icons";
import { conversationSummary } from "../model/github-sync";
import { VisitStatus } from "../review/VisitStatus";
import { useReview } from "../state/context";
import { cx, plural } from "../util";

// The whole review as one list, in the order it is walked. Top-level rows are the big picture,
// the structure, each group, the proven-harmless page and the submit page; the row you're in
// opens its pages (a group's decisions and its details, and under the details the decisions about
// its code). Small headings between the groups give orientation: one "Groups" heading, or the
// sections of a PR with many groups, and "Finish" for what follows them. The current page's row is lighter, and that highlight glides
// along as you move.

const TRIAGE_BORDER = {
  "verified-harmless": "rv:bg-harmless",
  "routine": "rv:bg-routine",
  "trivial": "rv:bg-trivial",
  "needs-you": "rv:bg-needs",
} as const;

/** How far in a row is indented, by its depth. */
const INDENT = ["rv:pl-5", "rv:pl-11", "rv:pl-[4.25rem]"] as const;

function StepIcon({ step }: { step: Step }) {
  const model = useReview((s) => s.model);
  const answers = useReview((s) => s.answers);
  const size = "rv:size-4";
  // The review's own pages weigh like the groups: a larger icon, as dark as their text.
  const page = "rv:size-[18px] rv:text-muted";
  switch (step.kind) {
    case "big-picture":
      return <BookOpen className={page} aria-hidden />;
    case "structure":
      return <Boxes className={page} aria-hidden />;
    case "details":
      return <Code className={cx(size, "rv:text-subtle")} aria-hidden />;
    case "harmless":
      return <ShieldCheck className={page} aria-hidden />;
    case "summary":
      return <ListChecks className={page} aria-hidden />;
    case "group":
      return <VisitStatus groupId={step.groupId} />;
    case "decision": {
      const question = model.questionById.get(step.questionId);
      if (!question) return null;
      if (isAnswered(findAnswer(answers, question.id))) {
        return <CircleCheck className={cx(size, "rv:text-approve-text")} aria-label="answered" />;
      }
      const Icon = KIND_ICON[question.kind];
      return <Icon className={cx(size, "rv:text-subtle")} aria-hidden />;
    }
  }
}

/** The lighter background of the current row; it glides to the next one. */
function Selection() {
  return <motion.span layoutId="nav-selection" transition={GLIDE} className="rv:absolute rv:inset-0 rv:bg-surface" />;
}

/** The size of groups, in fixed columns so the numbers line up from row to row. */
function Size({ groups }: { groups: Group[] }) {
  const model = useReview((s) => s.model);
  const stats = groups.map((g) => groupStats(model, g));
  const sum = (key: "files" | "additions" | "deletions") => stats.reduce((n, s) => n + s[key], 0);
  return (
    <span className="rv:grid rv:grid-cols-[1fr_5ch_5ch] rv:items-baseline rv:text-[11.5px] rv:text-subtle">
      <span className="rv:truncate">{plural(sum("files"), "file")}</span>
      <span className="rv:text-right rv:font-mono rv:text-add rv:tabular-nums">+{sum("additions")}</span>
      <span className="rv:text-right rv:font-mono rv:text-del rv:tabular-nums">−{sum("deletions")}</span>
    </span>
  );
}

/** What waits on one of the review's own pages, under its title: so it weighs like a group. */
function PageSummary({ step }: { step: Step }) {
  const model = useReview((s) => s.model);
  const answers = useReview((s) => s.answers);
  const github = useReview((s) => s.github);
  const line = (...parts: (string | false)[]) => (
    <span className="rv:block rv:truncate rv:text-[11.5px] rv:text-subtle">{parts.filter(Boolean).join(" · ")}</span>
  );
  switch (step.kind) {
    case "big-picture": {
      const decisions = model.questionsByLayer["big-picture"].length;
      const mismatches = model.bundle.layers.bigPicture.mismatches.length;
      return line(
        decisions > 0 ? plural(decisions, "decision") : "What it's for",
        mismatches > 0 && plural(mismatches, "mismatch", "mismatches"),
        ...conversationSummary(github.review?.conversation ?? [])
      );
    }
    case "structure": {
      const groups = walkedGroups(model);
      const needYou = groups.filter((g) => g.triage.level === "needs-you").length;
      return line(plural(groups.length, "group"), needYou > 0 && `${needYou} need${needYou === 1 ? "s" : ""} you`);
    }
    case "harmless":
      return <Size groups={model.groups.filter((g) => waitsAsHarmless(model, g))} />;
    case "summary": {
      const decided = model.bundle.questions.filter((q) => isAnswered(findAnswer(answers, q.id))).length;
      return line(
        model.bundle.questions.length > 0
          ? `${decided} of ${model.bundle.questions.length} decided`
          : "Your review on GitHub"
      );
    }
    default:
      return null;
  }
}

/** The review's own pages: what gets a subtitle, and the bar the proven-harmless page shares with its groups. */
const PAGES = new Set<Step["kind"]>(["big-picture", "structure", "harmless", "summary"]);

function Heading({ children }: { children: string }) {
  return (
    <li
      aria-hidden
      className="rv:px-5 rv:pt-5 rv:pb-1.5 rv:text-[11px] rv:font-semibold rv:tracking-wider rv:text-subtle rv:uppercase"
    >
      {children}
    </li>
  );
}

function Row({ step, index, depth }: { step: Step; index: number; depth: number }) {
  const model = useReview((s) => s.model);
  const position = useReview((s) => s.position);
  const go = useReview((s) => s.go);
  const current = index === position.index;
  const group = step.kind === "group" ? model.groupById.get(step.groupId) : undefined;
  const page = PAGES.has(step.kind);
  const label = stepLabel(model, step);
  const bar = group
    ? TRIAGE_BORDER[group.triage.level]
    : step.kind === "harmless"
      ? TRIAGE_BORDER["verified-harmless"]
      : null;
  return (
    <li className={cx("rv:relative", depth === 0 && "rv:border-t rv:border-line")}>
      {bar && <span aria-hidden className={cx("rv:absolute rv:inset-y-0 rv:left-0 rv:z-10 rv:w-[3px]", bar)} />}
      {current && <Selection />}
      <button
        type="button"
        onClick={() => go(index)}
        aria-current={current ? "step" : undefined}
        data-rv-tip={label}
        className={cx(
          "rv:relative rv:grid rv:w-full rv:grid-cols-[1rem_minmax(0,1fr)] rv:items-center rv:gap-x-2.5 rv:gap-y-0.5 rv:pr-5 rv:text-left rv:transition-colors",
          INDENT[depth] ?? INDENT[2],
          depth === 0 ? "rv:py-2.5 rv:text-[13px]" : "rv:py-1.5 rv:text-[12.5px]",
          current ? "rv:text-fg" : "rv:text-muted rv:hover:bg-surface/50 rv:hover:text-fg"
        )}
      >
        <span className="rv:flex rv:justify-center">
          <StepIcon step={step} />
        </span>
        <span className={cx("rv:truncate", page && "rv:font-medium")}>{label}</span>
        {(group || page) && (
          <span className="rv:col-start-2">{group ? <Size groups={[group]} /> : <PageSummary step={step} />}</span>
        )}
      </button>
    </li>
  );
}

/** The review's pages, in order, with their status: a map of where you are. */
export function PathNav({ width }: { width: number }) {
  const model = useReview((s) => s.model);
  const path = useReview((s) => s.path);
  const position = useReview((s) => s.position);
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
      className="rv:hidden rv:shrink-0 rv:[scrollbar-gutter:stable] rv:overflow-y-auto rv:border-r rv:border-line rv:bg-sidebar rv:lg:block"
    >
      <LayoutGroup id={id}>
        <ol className="rv:border-b rv:border-line">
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
