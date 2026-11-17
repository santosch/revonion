import type { Group, Hunk, OutlineEntry } from "@revonion/schema";
import { ChevronRight, FileCode } from "lucide-react";
import { useState } from "react";
import { FileDiff } from "../code/FileDiff";
import { CodeWarningsContext, type CodeWarnings } from "../code/warnings";
import { warningState } from "../model/answers";
import { groupFiles, type GroupFile } from "../model/review-model";
import { CODE_INSET, FULL_BLEED } from "../primitives/layout";
import { useReview } from "../state/context";
import { cx } from "../util";
import { AnchorExcerpt } from "./AnchorExcerpt";

// A group's files, each with its +/- counts and the structure it adds or changes (functions,
// types, routes…). A file opens to its code; an entry of its structure opens to its lines. On a
// group's page the files start folded, on its details page open.

const KIND_LABEL: Record<OutlineEntry["kind"], string> = {
  module: "module",
  class: "class",
  interface: "interface",
  type: "type",
  function: "function",
  method: "method",
  component: "component",
  route: "route",
  table: "table",
  config: "config",
  other: "",
};

const CHANGE_CLASS: Record<OutlineEntry["change"], string> = {
  added: "or:text-add",
  modified: "or:text-muted",
  removed: "or:text-del or:line-through",
};

const STATUS: Partial<Record<string, string>> = {
  added: "new file",
  deleted: "deleted",
  renamed: "moved",
  copied: "copied",
};

/** The lines a group's part of a file adds and removes. */
function countLines(hunks: Hunk[]) {
  let additions = 0;
  let deletions = 0;
  for (const hunk of hunks) {
    for (const line of hunk.patch.split("\n")) {
      if (line.startsWith("+")) additions++;
      else if (line.startsWith("-")) deletions++;
    }
  }
  return { additions, deletions };
}

function OutlineRow({ entry }: { entry: OutlineEntry }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cx(
          // Indented under the file's name: past its chevron and icon.
          "or:flex or:w-full or:items-baseline or:gap-3 or:py-1.5 or:pr-(--or-code-inset) or:pl-[calc(var(--or-code-inset)+3.25rem)] or:text-left or:transition-colors or:hover:text-accent"
        )}
      >
        <ChevronRight
          className={cx(
            "or:size-3.5 or:shrink-0 or:self-center or:text-subtle or:transition-transform",
            open && "or:rotate-90"
          )}
          aria-hidden
        />
        <span className="or:w-20 or:shrink-0 or:text-xs or:text-subtle">{KIND_LABEL[entry.kind]}</span>
        <span className="or:min-w-0 or:flex-1 or:truncate or:font-mono or:text-[13px]">
          <span className={cx("or:font-semibold", CHANGE_CLASS[entry.change])}>{entry.name}</span>
          {entry.signature && <span className="or:ml-2 or:text-muted">{entry.signature}</span>}
        </span>
        <span className={cx("or:shrink-0 or:text-xs", CHANGE_CLASS[entry.change])}>{entry.change}</span>
      </button>
      {open && (
        <div className="or:pb-3">
          <AnchorExcerpt anchor={entry.anchor} />
        </div>
      )}
    </li>
  );
}

function FileRow({
  groupFile,
  outline,
  startOpen,
}: {
  groupFile: GroupFile;
  outline: OutlineEntry[];
  startOpen: boolean;
}) {
  const { model, diffMode } = useReview();
  const [open, setOpen] = useState(startOpen);
  const { file, hunks } = groupFile;
  const stats = countLines(hunks);
  if (open) {
    return (
      <FileDiff
        file={file}
        hunks={hunks}
        mode={diffMode}
        stats={stats}
        onCollapse={() => setOpen(false)}
        describeOther={(hunk) => {
          const owner = model.groupByHunk.get(hunk.id);
          return owner ? `Changed lines from “${owner.title}”` : "Changed lines from another group";
        }}
      />
    );
  }
  const title = file.previousPath ? `${file.previousPath} → ${file.path}` : file.path;
  const slash = title.lastIndexOf("/") + 1;
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={false}
        className={cx(
          "or:flex or:h-11 or:w-full or:items-center or:gap-2.5 or:text-left or:text-[13px] or:transition-colors or:hover:bg-sunken",
          CODE_INSET
        )}
      >
        <ChevronRight className="or:size-3.5 or:shrink-0 or:text-subtle" aria-hidden />
        <FileCode className="or:size-4 or:shrink-0 or:text-muted" aria-hidden />
        <span className="or:min-w-0 or:truncate or:font-mono">
          <span className="or:text-muted">{title.slice(0, slash)}</span>
          <span className="or:font-medium or:text-fg">{title.slice(slash)}</span>
        </span>
        {STATUS[file.status] && <span className="or:shrink-0 or:text-xs or:text-subtle">{STATUS[file.status]}</span>}
        <span className="or:ml-auto or:shrink-0 or:font-mono or:text-xs or:tabular-nums">
          <span className="or:text-add">+{stats.additions}</span>{" "}
          <span className="or:text-del">−{stats.deletions}</span>
        </span>
      </button>
      {outline.length > 0 && (
        <ul className="or:pb-2">
          {outline.map((entry) => (
            <OutlineRow key={`${entry.anchor.startLine}:${entry.kind}:${entry.name}`} entry={entry} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** The files of one or more groups, across the full width, one hairline between files. */
export function FileList({ groups, open = false }: { groups: Group[]; open?: boolean }) {
  const { model, answers, respondToWarning } = useReview();
  const warnings: CodeWarnings = {
    warnings: groups.flatMap((g) => model.warningsByGroup.get(g.id) ?? []),
    state: (warning) => warningState(answers, warning),
    dismiss: (warning) => respondToWarning(warning.id, { state: "dismissed" }),
    reopen: (warning) => respondToWarning(warning.id, null),
    commented: (warning, lineCommentId) => respondToWarning(warning.id, { state: "commented", lineCommentId }),
  };
  const files = groups.flatMap((group) =>
    groupFiles(model, group).map((groupFile) => ({
      groupFile,
      outline: group.outline.filter((entry) => entry.anchor.path === groupFile.file.path),
      key: `${group.id}:${groupFile.file.path}`,
    }))
  );
  return (
    <CodeWarningsContext value={warnings}>
      <div className={cx(FULL_BLEED, "or:divide-y or:divide-line or:border-y or:border-line")}>
        {files.map(({ groupFile, outline, key }) => (
          <FileRow key={key} groupFile={groupFile} outline={outline} startOpen={open} />
        ))}
      </div>
    </CodeWarningsContext>
  );
}
