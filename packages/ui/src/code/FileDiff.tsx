import type { FileChange, Hunk } from "@onion-review/schema";
import { ChevronDown, ChevronsUpDown, ChevronUp, Maximize2 } from "lucide-react";
import { startTransition, useState, type ReactNode } from "react";
import { parsePatch } from "../model/diff";
import { canReveal, fileSegments, revealGap, wholeFileLines, type Gap, type Revealed } from "../model/file-view";
import { languageFor } from "../model/language";
import type { DiffMode } from "../model/preferences";
import { Dialog } from "../primitives/Dialog";
import { plural } from "../util";
import { CodeBlock } from "./CodeBlock";
import { DiffView } from "./DiffView";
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
 * One file of a change: the shown hunks, with the unchanged lines between them hidden behind rows
 * that reveal them when clicked, and the whole file in a full-size dialog. Hunks of the file that belong to
 * something else (`describeOther`) stay collapsed in their place.
 */
export function FileDiff({
  file,
  hunks,
  mode,
  describeOther,
}: {
  file: FileChange;
  hunks: Hunk[];
  mode: DiffMode;
  describeOther?: (hunk: Hunk) => ReactNode;
}) {
  const [revealed, setRevealed] = useState<Record<string, Revealed>>({});
  const [whole, setWhole] = useState(false);
  const lang = languageFor(file.path, file.language);
  const revealable = canReveal(file);

  const items: DiffItem[] = [];
  if (hunks.length > 0) {
    for (const segment of fileSegments(file, new Set(hunks.map((h) => h.id)))) {
      if (segment.kind === "hunk") {
        if (segment.shown) items.push(...asItems(parsePatch(segment.hunk)));
        else {
          items.push({
            kind: "row",
            key: segment.hunk.id,
            content: describeOther?.(segment.hunk) ?? "Changed lines that belong elsewhere",
          });
        }
        continue;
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
              icon: <Icon className="or:size-3.5" aria-hidden />,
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
    }
  }

  const title = file.previousPath ? `${file.previousPath} → ${file.path}` : file.path;
  return (
    <CodeBlock
      framed={false}
      title={title}
      meta={STATUS[file.status]}
      action={
        <>
          <span className="or:font-mono or:tabular-nums">
            <span className="or:text-add">+{file.additions}</span>{" "}
            <span className="or:text-del">−{file.deletions}</span>
          </span>
          {revealable && (
            <button
              type="button"
              onClick={() => setWhole(true)}
              aria-label="Show the whole file"
              title="Show the whole file"
              className="or:-m-1.5 or:rounded-md or:p-1.5 or:text-muted or:transition-colors or:hover:bg-surface or:hover:text-accent"
            >
              <Maximize2 className="or:size-4" aria-hidden />
            </button>
          )}
        </>
      }
    >
      {items.length === 0 ? (
        <p className="or:px-(--or-code-inset) or:py-2.5 or:text-xs or:text-muted">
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
          title={<span className="or:font-mono or:text-[13px]">{title}</span>}
        >
          <DiffView items={asItems(wholeFileLines(file))} lang={lang} mode={mode} file={file} commentPath={file.path} />
        </Dialog>
      )}
    </CodeBlock>
  );
}
