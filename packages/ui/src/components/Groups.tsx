import type { Group, OutlineEntry } from "@onion-review/schema";
import { ChevronDown, ChevronRight, CircleCheck, Eye, RotateCcw } from "lucide-react";
import { useState } from "react";
import { useReview } from "../context";
import { groupVisit } from "../model/answers";
import { groupFiles, groupQuestions, groupStats } from "../model/review-model";
import { cx, plural } from "../util";
import { SinceBadge, TriageBadge } from "./Badges";
import { AnchorView, FileDiff } from "./Code";
import { Markdown } from "./Markdown";
import { QuestionList } from "./QuestionCard";

function Stats({ group }: { group: Group }) {
  const { model } = useReview();
  const stats = groupStats(model, group);
  return (
    <span className="or:shrink-0 or:font-mono or:text-xs or:text-subtle">
      {plural(stats.files, "file")} · <span className="or:text-add">+{stats.additions}</span>{" "}
      <span className="or:text-del">−{stats.deletions}</span>
    </span>
  );
}

export function VisitState({ groupId }: { groupId: string }) {
  const { answers } = useReview();
  const state = groupVisit(answers, groupId);
  if (state === "reviewed")
    return <CircleCheck className="or:size-4 or:shrink-0 or:text-harmless" aria-label="reviewed" />;
  if (state === "skimmed") return <Eye className="or:size-4 or:shrink-0 or:text-harmless" aria-label="skimmed" />;
  return <span className="or:size-4 or:shrink-0 or:rounded-full or:border-2 or:border-line" aria-label="not visited" />;
}

function VisitButtons({ group }: { group: Group }) {
  const { answers, visit } = useReview();
  const state = groupVisit(answers, group.id);
  const button = "or:inline-flex or:items-center or:gap-1.5 or:rounded-md or:border or:px-3 or:py-1.5 or:text-[13px]";
  if (state) {
    return (
      <div className="or:flex or:items-center or:gap-3 or:text-[13px] or:text-muted">
        <span className="or:inline-flex or:items-center or:gap-1.5 or:text-harmless">
          <VisitState groupId={group.id} /> Marked as {state}
        </span>
        <button
          type="button"
          onClick={() => visit(group.id, null)}
          className="or:inline-flex or:items-center or:gap-1 or:hover:text-fg"
        >
          <RotateCcw className="or:size-3.5" aria-hidden /> undo
        </button>
      </div>
    );
  }
  return (
    <div className="or:flex or:flex-wrap or:gap-2">
      <button
        type="button"
        onClick={() => visit(group.id, "reviewed")}
        className={cx(button, "or:border-accent or:bg-accent or:text-on-accent or:hover:opacity-90")}
      >
        <CircleCheck className="or:size-4" aria-hidden /> Mark as reviewed
      </button>
      {group.triage.level !== "needs-you" && (
        <button
          type="button"
          onClick={() => visit(group.id, "skimmed")}
          className={cx(button, "or:border-line or:bg-surface or:hover:bg-sunken")}
        >
          <Eye className="or:size-4" aria-hidden /> Mark as skimmed
        </button>
      )}
    </div>
  );
}

function TriageReason({ group }: { group: Group }) {
  const { triage } = group;
  const prefix =
    triage.level === "verified-harmless"
      ? `Verified (${triage.proof.replaceAll("-", " ")}): `
      : triage.level === "routine"
        ? "AI judgment: "
        : "Why you: ";
  return (
    <p className="or:text-xs or:text-muted">
      <span className="or:font-medium">{prefix}</span>
      {triage.reason}
    </p>
  );
}

/**
 * All of a group's code. Where questions already show the parts that matter, the full code
 * starts collapsed, so it doesn't turn into a wall again.
 */
function GroupCode({ group, collapsed }: { group: Group; collapsed: boolean }) {
  const { model } = useReview();
  const [show, setShow] = useState(!collapsed);
  const files = groupFiles(model, group);
  const stats = groupStats(model, group);
  return (
    <div className="or:space-y-3">
      <div className="or:flex or:items-center or:gap-3">
        <h4 className="or:text-xs or:font-semibold or:tracking-wide or:text-muted or:uppercase">All the code</h4>
        {collapsed && (
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            aria-expanded={show}
            className="or:inline-flex or:items-center or:gap-1 or:text-xs or:text-accent or:hover:underline"
          >
            {show ? (
              <ChevronDown className="or:size-3.5" aria-hidden />
            ) : (
              <ChevronRight className="or:size-3.5" aria-hidden />
            )}
            {show ? "hide" : `show ${plural(files.length, "file")} (+${stats.additions} −${stats.deletions})`}
          </button>
        )}
      </div>
      {show && files.map(({ file, hunks }) => <FileDiff key={file.path} file={file} hunks={hunks} />)}
    </div>
  );
}

/** Layer 3: a group with its code. Collapsed groups can be skimmed with one click. */
export function GroupSection({ group }: { group: Group }) {
  const { model, answers, isGroupOpen, toggleGroup, visit } = useReview();
  const open = isGroupOpen(group.id);
  const questions = groupQuestions(model, group.id, "details");
  const visited = groupVisit(answers, group.id);
  const previousRound = model.bundle.round.previous?.number;

  return (
    <section
      data-group-id={group.id}
      className={cx(
        "or:scroll-mt-4 or:overflow-hidden or:rounded-lg or:border or:bg-surface",
        group.triage.level === "needs-you" && !visited ? "or:border-needs/40" : "or:border-line"
      )}
    >
      <div className="or:flex or:items-center or:gap-3 or:px-4 or:py-3">
        <button
          type="button"
          onClick={() => toggleGroup(group.id)}
          aria-expanded={open}
          className="or:flex or:min-w-0 or:flex-1 or:items-center or:gap-3 or:text-left"
        >
          {open ? (
            <ChevronDown className="or:size-4 or:shrink-0 or:text-subtle" aria-hidden />
          ) : (
            <ChevronRight className="or:size-4 or:shrink-0 or:text-subtle" aria-hidden />
          )}
          <VisitState groupId={group.id} />
          <span className="or:min-w-0 or:truncate or:font-semibold">{group.title}</span>
          <TriageBadge triage={group.triage} />
          {questions.length > 0 && (
            <span className="or:shrink-0 or:text-xs or:text-needs">{plural(questions.length, "question")}</span>
          )}
        </button>
        <span className="or:hidden or:items-center or:gap-3 or:md:flex">
          <SinceBadge since={group.sinceLastRound} previousRound={previousRound} />
          <Stats group={group} />
        </span>
        {!open && !visited && group.triage.level !== "needs-you" && (
          <button
            type="button"
            onClick={() => visit(group.id, "skimmed")}
            className="or:inline-flex or:shrink-0 or:items-center or:gap-1 or:rounded-md or:border or:border-line or:px-2 or:py-1 or:text-xs or:hover:bg-sunken"
          >
            <Eye className="or:size-3.5" aria-hidden /> Skimmed
          </button>
        )}
      </div>

      {open && (
        <div className="or:space-y-4 or:border-t or:border-line or:px-4 or:py-4">
          <div className="or:space-y-1">
            <Markdown>{group.summary}</Markdown>
            <TriageReason group={group} />
          </div>
          <QuestionList questions={questions} title="Your decisions here" />
          <GroupCode group={group} collapsed={questions.length > 0} />
          <VisitButtons group={group} />
        </div>
      )}
    </section>
  );
}

const KIND_LABEL: Record<OutlineEntry["kind"], string> = {
  module: "module",
  class: "class",
  interface: "interface",
  type: "type",
  function: "fn",
  method: "method",
  component: "component",
  route: "route",
  table: "table",
  config: "config",
  other: "",
};

const CHANGE_CLASS: Record<OutlineEntry["change"], string> = {
  added: "or:text-add",
  modified: "or:text-routine",
  removed: "or:text-del or:line-through",
};

function OutlineRow({ entry }: { entry: OutlineEntry }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <li>
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        aria-expanded={expanded}
        className="or:flex or:w-full or:items-baseline or:gap-3 or:rounded-md or:px-2 or:py-1.5 or:text-left or:hover:bg-sunken"
      >
        <span className="or:w-20 or:shrink-0 or:text-right or:font-mono or:text-[11px] or:text-subtle">
          {KIND_LABEL[entry.kind]}
        </span>
        <span className="or:min-w-0 or:flex-1 or:font-mono or:text-[12.5px]">
          <span className={cx("or:font-semibold", CHANGE_CLASS[entry.change])}>{entry.name}</span>
          {entry.signature && <span className="or:ml-2 or:text-muted">{entry.signature}</span>}
        </span>
        <span className={cx("or:shrink-0 or:text-[11px]", CHANGE_CLASS[entry.change])}>{entry.change}</span>
      </button>
      {expanded && (
        <div className="or:mt-1 or:mb-2 or:ml-[5.75rem]">
          <AnchorView anchor={entry.anchor} />
        </div>
      )}
    </li>
  );
}

/** Layer 2: the shape of a group, with bodies collapsed. */
export function GroupOutline({ group }: { group: Group }) {
  const { model, openGroup } = useReview();
  const questions = groupQuestions(model, group.id, "architecture");
  const previousRound = model.bundle.round.previous?.number;

  if (group.triage.level === "verified-harmless" && questions.length === 0) {
    return (
      <section
        data-group-id={group.id}
        className="or:flex or:scroll-mt-4 or:items-center or:gap-3 or:rounded-lg or:border or:border-line or:bg-surface or:px-4 or:py-2.5"
      >
        <VisitState groupId={group.id} />
        <span className="or:min-w-0 or:flex-1 or:truncate">{group.title}</span>
        <TriageBadge triage={group.triage} />
        <button
          type="button"
          onClick={() => openGroup(group.id, "details")}
          className="or:shrink-0 or:text-xs or:text-accent or:hover:underline"
        >
          code
        </button>
      </section>
    );
  }

  return (
    <section
      data-group-id={group.id}
      className="or:scroll-mt-4 or:space-y-3 or:rounded-lg or:border or:border-line or:bg-surface or:p-4"
    >
      <header className="or:flex or:flex-wrap or:items-center or:gap-x-3 or:gap-y-1">
        <VisitState groupId={group.id} />
        <h3 className="or:min-w-0 or:font-semibold">{group.title}</h3>
        <TriageBadge triage={group.triage} />
        <SinceBadge since={group.sinceLastRound} previousRound={previousRound} />
        <span className="or:ml-auto or:flex or:items-center or:gap-3">
          <Stats group={group} />
          <button
            type="button"
            onClick={() => openGroup(group.id, "details")}
            className="or:text-xs or:text-accent or:hover:underline"
          >
            details →
          </button>
        </span>
      </header>
      <Markdown className="or:text-muted">{group.summary}</Markdown>
      {group.outline.length > 0 ? (
        <ul className="or:-mx-2">
          {group.outline.map((entry) => (
            <OutlineRow key={`${entry.kind}:${entry.name}`} entry={entry} />
          ))}
        </ul>
      ) : (
        <p className="or:text-xs or:text-subtle">No structural changes.</p>
      )}
      <QuestionList questions={questions} />
    </section>
  );
}
