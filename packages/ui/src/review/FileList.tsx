import type { Group, Hunk, OutlineEntry, Warning } from "@revonion/schema";
import { ChevronRight, FileCode } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { FileDiff } from "../code/FileDiff";
import { CodeWarningsContext, warningsOn } from "../code/warnings";
import { asideOf } from "../model/aside";
import { groupFiles, type GroupFile } from "../model/review-model";
import { CODE_FRAME, CODE_INSET } from "../primitives/layout";
import { useReview } from "../state/context";
import { cx } from "../util";
import { Collapsible } from "../primitives/Collapsible";
import { UNFOLD } from "../primitives/motion";
import { AnchorExcerpt } from "./AnchorExcerpt";
import { WarningCount } from "./WarningCount";

// A group's files, each with its +/- counts and the structure it adds or changes (functions,
// types, routes…). A file opens to its code; an entry of its structure opens to its lines. On a
// group's page the files start folded, on its details page open, except files there is little to
// read in (tests, translations, generated files, lockfiles): they show their counts until opened.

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
  added: "rv:text-add",
  modified: "rv:text-muted",
  removed: "rv:text-del rv:line-through",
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

function OutlineRow({
  entry,
  warnings,
  openFile,
}: {
  entry: OutlineEntry;
  /** The warnings on its lines. */
  warnings: Warning[];
  openFile: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cx(
          // Indented under the file's name: past its chevron and icon.
          "rv:flex rv:w-full rv:items-baseline rv:gap-3 rv:py-1.5 rv:pr-(--rv-code-inset) rv:pl-[calc(var(--rv-code-inset)+3.25rem)] rv:text-left rv:transition-colors rv:hover:text-accent"
        )}
      >
        <ChevronRight
          className={cx(
            "rv:size-3.5 rv:shrink-0 rv:self-center rv:text-subtle rv:transition-transform",
            open && "rv:rotate-90"
          )}
          aria-hidden
        />
        <span className="rv:w-20 rv:shrink-0 rv:text-xs rv:text-subtle">{KIND_LABEL[entry.kind]}</span>
        <span className="rv:min-w-0 rv:truncate rv:font-mono rv:text-[13px]">
          <span className={cx("rv:font-semibold", CHANGE_CLASS[entry.change])}>{entry.name}</span>
          {entry.signature && <span className="rv:ml-2 rv:text-muted">{entry.signature}</span>}
        </span>
        <WarningCount warnings={warnings} />
        <span className={cx("rv:ml-auto rv:shrink-0 rv:text-xs", CHANGE_CLASS[entry.change])}>{entry.change}</span>
      </button>
      <Collapsible open={open} className="rv:pb-3">
        <AnchorExcerpt anchor={entry.anchor} openFile={openFile} />
      </Collapsible>
    </li>
  );
}

function FileRow({
  groupFile,
  outline,
  startOpen,
  warnings,
}: {
  groupFile: GroupFile;
  outline: OutlineEntry[];
  startOpen: boolean;
  /** The warnings of the groups shown. */
  warnings: Warning[];
}) {
  const model = useReview((s) => s.model);
  const diffMode = useReview((s) => s.diffMode);
  const diffOptions = useReview((s) => s.diffOptions);
  const target = useReview((s) => s.target);
  const { file, hunks } = groupFile;
  const label = asideOf(file, hunks);
  // Formatting only waits folded only while the reviewer folds formatting.
  const aside = label === "formatting only" && !diffOptions.foldFormatting ? null : label;
  // Open where the code is to be read, unless there is little to read in it; a warning in it opens
  // it, and so does being where the reviewer was sent (a comment in it).
  const fileWarnings = warningsOn(warnings, file.path);
  const [open, setOpen] = useState(
    () => target?.path === file.path || (startOpen && (!aside || fileWarnings.length > 0))
  );
  // Sent here while already on the page (a warning's count in the group's header): it opens.
  const [seenTarget, setSeenTarget] = useState(target);
  if (target !== seenTarget) {
    setSeenTarget(target);
    if (target?.path === file.path) setOpen(true);
  }
  const stats = countLines(hunks);
  const title = file.previousPath ? `${file.previousPath} → ${file.path}` : file.path;
  const slash = title.lastIndexOf("/") + 1;
  // The folded row and the open code fold into each other.
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div key="code" {...UNFOLD} className="rv:overflow-y-clip">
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
        </motion.div>
      ) : (
        <motion.div key="folded" {...UNFOLD} className="rv:overflow-y-clip">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-expanded={false}
            className={cx(
              "rv:flex rv:h-11 rv:w-full rv:items-center rv:gap-2.5 rv:text-left rv:text-[13px] rv:transition-colors rv:hover:bg-sunken",
              CODE_INSET
            )}
          >
            <ChevronRight className="rv:size-3.5 rv:shrink-0 rv:text-subtle" aria-hidden />
            <FileCode className="rv:size-4 rv:shrink-0 rv:text-muted" aria-hidden />
            <span className="rv:min-w-0 rv:truncate rv:font-mono">
              <span className="rv:text-muted">{title.slice(0, slash)}</span>
              <span className="rv:font-medium rv:text-fg">{title.slice(slash)}</span>
            </span>
            <WarningCount warnings={fileWarnings} />
            {STATUS[file.status] && (
              <span className="rv:shrink-0 rv:text-xs rv:text-subtle">{STATUS[file.status]}</span>
            )}
            {aside && <span className="rv:shrink-0 rv:text-xs rv:text-subtle">{aside}</span>}
            <span className="rv:ml-auto rv:shrink-0 rv:font-mono rv:text-xs rv:tabular-nums">
              <span className="rv:text-add">+{stats.additions}</span>{" "}
              <span className="rv:text-del">−{stats.deletions}</span>
            </span>
          </button>
          {outline.length > 0 && (
            <ul className="rv:pb-2">
              {outline.map((entry) => (
                <OutlineRow
                  key={`${entry.anchor.startLine}:${entry.kind}:${entry.name}`}
                  entry={entry}
                  warnings={warningsOn(fileWarnings, file.path, entry.anchor)}
                  openFile={() => setOpen(true)}
                />
              ))}
            </ul>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** The files of one or more groups, across the full width, one hairline between files. */
export function FileList({ groups, open = false }: { groups: Group[]; open?: boolean }) {
  const model = useReview((s) => s.model);
  // The same list while the groups are the same, so the code views don't render again for it.
  const ids = groups.map((g) => g.id).join("\n");
  const warnings = useMemo(() => ids.split("\n").flatMap((id) => model.warningsByGroup.get(id) ?? []), [ids, model]);
  const files = groups.flatMap((group) =>
    groupFiles(model, group).map((groupFile) => ({
      groupFile,
      outline: group.outline.filter((entry) => entry.anchor.path === groupFile.file.path),
      key: `${group.id}:${groupFile.file.path}`,
    }))
  );
  return (
    <CodeWarningsContext value={warnings}>
      <div className={cx(CODE_FRAME, "rv:divide-y rv:divide-line")}>
        {files.map(({ groupFile, outline, key }) => (
          <FileRow key={key} groupFile={groupFile} outline={outline} startOpen={open} warnings={warnings} />
        ))}
      </div>
    </CodeWarningsContext>
  );
}
