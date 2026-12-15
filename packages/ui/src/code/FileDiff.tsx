import { isFormattingOnly, type FileChange, type Hunk, type Warning } from "@revonion/schema";
import { ChevronDown, ChevronsUpDown, ChevronUp, Maximize2, MoveRight, WrapText } from "lucide-react";
import { startTransition, useState, type ReactNode } from "react";
import { parsePatch, type CodeLine } from "../model/diff";
import {
  canReveal,
  fileSegments,
  foldElsewhere,
  revealGap,
  wholeFileLines,
  type Elsewhere,
  type FileSegment,
  type Gap,
  type Revealed,
} from "../model/file-view";
import { languageFor } from "../model/language";
import { withMoves } from "../model/moved";
import type { DiffMode } from "../model/preferences";
import { Dialog } from "../primitives/Dialog";
import { useShallow } from "zustand/react/shallow";
import { useReview } from "../state/context";
import { plural } from "../util";
import { CodeBlock } from "./CodeBlock";
import { DiffView } from "./DiffView";
import { useCodeWarnings, useWarningState } from "./warnings";
import { WarningView } from "./WarningView";
import { asItems, type DiffItem } from "./items";

/** How many lines one click reveals. */
const STEP = 20;

const STATUS: Partial<Record<FileChange["status"], string>> = {
  added: "new file",
  deleted: "deleted",
  renamed: "moved",
  copied: "copied",
};

/** What one click on hidden lines reveals: all of them when there are few, else more context next to the changes. */
function revealMore(gap: Gap, hidden: number, current: Revealed): Revealed {
  if (hidden <= 2 * STEP) return { ...current, top: current.top + hidden };
  if (gap.position === "start") return { ...current, bottom: current.bottom + STEP };
  if (gap.position === "end") return { ...current, top: current.top + STEP };
  return { top: current.top + STEP / 2, bottom: current.bottom + STEP / 2 };
}

const GAP_ICON = { start: ChevronUp, between: ChevronsUpDown, end: ChevronDown } as const;

/**
 * What a folded stretch of other groups' changes holds: how many lines, how many changes, and from
 * which groups (by `groupOf`, the title of a change's group).
 */
function describeElsewhere(elsewhere: Elsewhere, groupOf: (hunk: Hunk) => string | undefined): string {
  const titles = [...new Set(elsewhere.hunks.map((hunk) => groupOf(hunk) ?? null))];
  const named = titles.filter((t): t is string => t !== null).map((t) => `“${t}”`);
  const from =
    named.length === 0
      ? "another group"
      : named.length === 1 && titles.length === 1
        ? named[0]
        : named.length === 2 && titles.length === 2
          ? `${named[0]} and ${named[1]}`
          : `${named[0]} and ${plural(titles.length - 1, "other group")}`;
  const what = `${plural(elsewhere.hunks.length, "change")} from ${from}`;
  return elsewhere.lines === null
    ? `The rest of the file, with ${what}`
    : `${plural(elsewhere.lines, "line")} with ${what}`;
}

/** Unchanged lines kept next to a change in moved code. */
const MOVED_CONTEXT = 1;

/**
 * Moved code's own diff, as a folded move shows it: what changed on the way with a line around
 * it; the lines that came as they were fold into rows that open the whole move.
 */
function changedOnTheWay(lines: CodeLine[], key: string, open: () => void): DiffItem[] {
  const near = (i: number) =>
    lines.slice(Math.max(0, i - MOVED_CONTEXT), i + MOVED_CONTEXT + 1).some((l) => l.kind !== "ctx");
  const items: DiffItem[] = [];
  let folded = 0;
  const fold = (at: number) => {
    if (folded === 0) return;
    items.push({
      kind: "row",
      key: `${key}~${at}`,
      content: plural(folded, "line as it was", "lines as they were"),
      icon: <ChevronsUpDown className="rv:size-3.5" aria-hidden />,
      onClick: open,
    });
    folded = 0;
  };
  for (const [i, line] of lines.entries()) {
    if (line.kind === "ctx" && !near(i)) folded++;
    else {
      fold(i);
      items.push({ kind: "line", line });
    }
  }
  fold(lines.length);
  return items;
}

/**
 * One file of a change: the shown hunks, with the unchanged lines between them hidden behind rows
 * that reveal them when clicked, and the whole file in a full-size dialog. Hunks of the file that belong to
 * something else (`describeOther`) stay collapsed in their place, and so do hunks that only
 * reformat, until clicked.
 */
export function FileDiff({
  file,
  hunks,
  mode,
  describeOther,
  stats,
  onCollapse,
}: {
  file: FileChange;
  hunks: Hunk[];
  mode: DiffMode;
  describeOther?: (hunk: Hunk) => ReactNode;
  /** The counts in the header, when not the whole file's (e.g. only one group's part of it). */
  stats?: { additions: number; deletions: number };
  /** Offers to fold the code away again, where a list opened it. */
  onCollapse?: () => void;
}) {
  const [revealed, setRevealed] = useState<Record<string, Revealed>>({});
  const [whole, setWhole] = useState(false);
  const [reformatted, setReformatted] = useState<ReadonlySet<string>>(() => new Set());
  // Stretches of other groups' changes the reviewer opened.
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set());
  // Moved code the reviewer opened, or folded where it starts open.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(() => new Set());
  const model = useReview((s) => s.model);
  const diffOptions = useReview((s) => s.diffOptions);
  // Where comments and conversations are on this file, as "side:start:end": the file renders again
  // only when they move, not for a comment's text or for other files.
  const notes = useReview(
    useShallow((s) =>
      [
        ...s.answers.lineComments.filter((c) => c.path === file.path),
        ...s.lineThreads.flatMap((t) => (t.path === file.path && t.at && t.at !== "file" ? [t.at] : [])),
      ].map((at) => `${at.side}:${at.startLine}:${at.endLine}`)
    )
  );
  const warnings = useCodeWarnings();
  const lang = languageFor(file.path, file.language);
  const revealable = canReveal(file);

  /** Whether a comment, a conversation or a warning is on lines of this file. */
  const noted = (side: "old" | "new", start: number, end: number) => {
    const on = (at: { side: "old" | "new"; startLine: number; endLine: number }) =>
      at.side === side && at.startLine <= end && at.endLine >= start;
    return (
      notes.some((note) => {
        const [noteSide, from, to] = note.split(":");
        return on({ side: noteSide as "old" | "new", startLine: Number(from), endLine: Number(to) });
      }) ||
      (warnings?.some((w) => w.anchor.path === file.path && on(w.anchor)) ?? false)
    );
  };

  /** A hunk's lines; code it moves folds into a row, with only what changed on the way. */
  const hunkItems = (hunk: Hunk): DiffItem[] =>
    (diffOptions.showMoves
      ? withMoves(model, hunk.id, parsePatch(hunk))
      : [{ kind: "lines" as const, lines: parsePatch(hunk) }]
    ).flatMap((part): DiffItem[] => {
      if (part.kind === "lines") return asItems(part.lines);
      const { move, side } = part;
      const here = side === "to" ? move.to : move.from;
      const there = side === "to" ? move.from : move.to;
      const key = `moved:${side}:${hunk.id}:${here.start}`;
      // Comments and warnings on its lines keep it open, unless the reviewer folds it.
      const open = noted(side === "to" ? "new" : "old", here.start, here.end) !== toggled.has(key);
      const toggle = () =>
        setToggled((all) => {
          const next = new Set(all);
          if (!next.delete(key)) next.add(key);
          return next;
        });
      const sameFile = there.path === file.path || there.path === file.previousPath;
      const place = `${sameFile ? "line " : `${there.path}:`}${there.start === there.end ? there.start : `${there.start}–${there.end}`}`;
      const what =
        side === "from"
          ? `Moved to ${place}`
          : `Moved from ${place}${move.changed === 0 ? ", unchanged" : ` · ${plural(move.changed, "line")} changed on the way`}`;
      const row: DiffItem = {
        kind: "row",
        key,
        content: what,
        icon: <MoveRight className="rv:size-3.5" aria-hidden />,
        onClick: toggle,
      };
      if (open) return [row, ...asItems(part.lines)];
      return part.changes ? [row, ...changedOnTheWay(part.changes, key, toggle)] : [row];
    });

  /** One segment's items: a change (its lines, or a row when it's folded or elsewhere), or unchanged lines. */
  const segmentItems = (segment: FileSegment): DiffItem[] => {
    const items: DiffItem[] = [];
    if (segment.kind === "hunk") {
      const { hunk } = segment;
      // A hunk that only reformats folds into a row, unless a comment, conversation or warning is on its lines.
      const onIt =
        noted("old", hunk.oldStart, hunk.oldStart + hunk.oldLines - 1) ||
        noted("new", hunk.newStart, hunk.newStart + hunk.newLines - 1);
      if (
        segment.shown &&
        diffOptions.foldFormatting &&
        !onIt &&
        !reformatted.has(hunk.id) &&
        isFormattingOnly(hunk, file.path)
      ) {
        const changed = hunk.patch.split("\n").filter((line) => /^[+-]/.test(line)).length;
        items.push({
          kind: "row",
          key: hunk.id,
          content: `Formatting only · ${plural(changed, "changed line")}`,
          icon: <WrapText className="rv:size-3.5" aria-hidden />,
          onClick: () => setReformatted((open) => new Set(open).add(hunk.id)),
        });
      } else if (segment.shown) items.push(...hunkItems(hunk));
      else {
        items.push({
          kind: "row",
          key: segment.hunk.id,
          content: describeOther?.(segment.hunk) ?? "Changed lines that belong elsewhere",
        });
      }
      return items;
    }
    const { gap } = segment;
    const shown = revealGap(file, gap, revealed[gap.id] ?? { top: 0, bottom: 0 });
    items.push(...asItems(shown.top));
    const { hidden } = shown;
    if (hidden !== 0) {
      const Icon = GAP_ICON[gap.position];
      items.push({
        kind: "row",
        key: gap.id,
        content: hidden === null ? "More unchanged lines" : plural(hidden, "more unchanged line"),
        ...(revealable &&
          hidden !== null && {
            icon: <Icon className="rv:size-3.5" aria-hidden />,
            // A transition keeps the highlighted code in place while the new lines are highlighted.
            onClick: () =>
              startTransition(() =>
                setRevealed((all) => ({
                  ...all,
                  [gap.id]: revealMore(gap, hidden, all[gap.id] ?? { top: 0, bottom: 0 }),
                }))
              ),
          }),
      });
    }
    items.push(...asItems(shown.bottom));
    return items;
  };

  // The other groups' changes between the ones shown fold into one row each, a click lists them.
  const items: DiffItem[] = [];
  if (hunks.length > 0) {
    for (const part of foldElsewhere(fileSegments(file, new Set(hunks.map((h) => h.id))))) {
      if (part.kind !== "elsewhere") items.push(...segmentItems(part));
      else if (unfolded.has(part.elsewhere.id)) items.push(...part.elsewhere.segments.flatMap(segmentItems));
      else {
        const { id } = part.elsewhere;
        items.push({
          kind: "row",
          key: id,
          content: describeElsewhere(part.elsewhere, (hunk) => model.groupByHunk.get(hunk.id)?.title),
          icon: <ChevronsUpDown className="rv:size-3.5" aria-hidden />,
          onClick: () => setUnfolded((all) => new Set(all).add(id)),
        });
      }
    }
  }

  // Warnings whose lines aren't on show here (outside the shown hunks) are listed above the code.
  const shownLines = new Set(
    items.flatMap((item) =>
      item.kind === "line"
        ? [
            ...(item.line.oldNo === undefined ? [] : [`old:${item.line.oldNo}`]),
            ...(item.line.newNo === undefined ? [] : [`new:${item.line.newNo}`]),
          ]
        : []
    )
  );
  const elsewhere =
    warnings?.filter((w) => w.anchor.path === file.path && !shownLines.has(`${w.anchor.side}:${w.anchor.endLine}`)) ??
    [];

  const title = file.previousPath ? `${file.previousPath} → ${file.path}` : file.path;
  return (
    <CodeBlock
      framed={false}
      title={title}
      {...(onCollapse ? { onFold: onCollapse } : {})}
      meta={STATUS[file.status]}
      action={
        <>
          <span className="rv:font-mono rv:tabular-nums">
            <span className="rv:text-add">+{(stats ?? file).additions}</span>{" "}
            <span className="rv:text-del">−{(stats ?? file).deletions}</span>
          </span>
          {revealable && (
            <button
              type="button"
              onClick={() => setWhole(true)}
              aria-label="Show the whole file"
              data-rv-tip="Show the whole file"
              className="rv:-m-1.5 rv:rounded-md rv:p-1.5 rv:text-muted rv:transition-colors rv:hover:bg-surface rv:hover:text-accent"
            >
              <Maximize2 className="rv:size-4" aria-hidden />
            </button>
          )}
        </>
      }
    >
      {elsewhere.length > 0 && (
        <ul className="rv:space-y-3 rv:border-b rv:border-line rv:px-(--rv-code-inset) rv:py-3">
          {elsewhere.map((warning) => (
            <ElsewhereWarning
              key={warning.id}
              warning={warning}
              onOpenFile={revealable ? () => setWhole(true) : undefined}
            />
          ))}
        </ul>
      )}
      {items.length === 0 ? (
        <p className="rv:px-(--rv-code-inset) rv:py-2.5 rv:text-xs rv:text-muted">
          {file.binary
            ? "Binary file, not shown."
            : file.status === "renamed" && file.additions + file.deletions === 0
              ? "Moved without content changes."
              : "Too large to show here."}
        </p>
      ) : (
        <DiffView items={items} lang={lang} mode={mode} file={file} commentPath={file.path} />
      )}
      {revealable && (
        <Dialog
          open={whole}
          onClose={() => setWhole(false)}
          size="full"
          title={<span className="rv:font-mono rv:text-[13px]">{title}</span>}
        >
          <DiffView items={asItems(wholeFileLines(file))} lang={lang} mode={mode} file={file} commentPath={file.path} />
        </Dialog>
      )}
    </CodeBlock>
  );
}

/** A warning on lines the shown code doesn't have: open, it offers the whole file to comment there. */
function ElsewhereWarning({ warning, onOpenFile }: { warning: Warning; onOpenFile: (() => void) | undefined }) {
  const open = useWarningState(warning) === "open";
  return (
    <li className="rv:space-y-2">
      <WarningView warning={warning} />
      {onOpenFile && open && (
        <button
          type="button"
          onClick={onOpenFile}
          className="rv:text-xs rv:text-accent rv:underline-offset-2 rv:hover:underline"
        >
          Its lines are outside the shown code: open the whole file to comment
        </button>
      )}
    </li>
  );
}
