import type { FileChange, Hunk } from "@onion-review/schema";
import { ChevronDown, ChevronUp, Maximize2 } from "lucide-react";
import { useState, type ReactNode } from "react";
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

const link = "or:inline-flex or:items-center or:gap-1 or:text-accent or:transition-colors or:hover:text-fg";

/** The row in place of hidden unchanged lines, with ways to reveal them. */
function GapRow({
  gap,
  hidden,
  revealable,
  onReveal,
}: {
  gap: Gap;
  hidden: number | null;
  revealable: boolean;
  onReveal: (change: (current: Revealed) => Revealed) => void;
}) {
  return (
    <div className="or:flex or:h-7 or:items-center or:gap-4 or:text-[12px] or:text-muted">
      <span>{hidden === null ? "More unchanged lines" : plural(hidden, "unchanged line")}</span>
      {revealable && hidden !== null && (
        <>
          {gap.position !== "start" && (
            <button type="button" className={link} onClick={() => onReveal((r) => ({ ...r, top: r.top + STEP }))}>
              <ChevronDown className="or:size-3.5" aria-hidden />
              {Math.min(STEP, hidden)} below
            </button>
          )}
          {gap.position !== "end" && (
            <button type="button" className={link} onClick={() => onReveal((r) => ({ ...r, bottom: r.bottom + STEP }))}>
              <ChevronUp className="or:size-3.5" aria-hidden />
              {Math.min(STEP, hidden)} above
            </button>
          )}
          {hidden > STEP && (
            <button type="button" className={link} onClick={() => onReveal((r) => ({ ...r, top: r.top + hidden }))}>
              all {hidden}
            </button>
          )}
        </>
      )}
    </div>
  );
}

/**
 * One file of a change: the shown hunks, with the unchanged lines between them hidden behind rows
 * that reveal them, and the whole file in a full-size dialog. Hunks of the file that belong to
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
            content: (
              <p className="or:flex or:h-7 or:items-center or:text-[12px] or:text-muted">
                {describeOther?.(segment.hunk) ?? "Changed lines that belong elsewhere"}
              </p>
            ),
          });
        }
        continue;
      }
      const { gap } = segment;
      const shown = revealGap(file, gap, revealed[gap.id] ?? { top: 0, bottom: 0 });
      items.push(...asItems(shown.top));
      if (shown.hidden !== 0) {
        items.push({
          kind: "row",
          key: gap.id,
          content: (
            <GapRow
              gap={gap}
              hidden={shown.hidden}
              revealable={revealable}
              onReveal={(change) =>
                setRevealed((all) => ({ ...all, [gap.id]: change(all[gap.id] ?? { top: 0, bottom: 0 }) }))
              }
            />
          ),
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
            <button type="button" onClick={() => setWhole(true)} className={link}>
              <Maximize2 className="or:size-3.5" aria-hidden />
              Whole file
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
        <DiffView items={items} lang={lang} mode={mode} file={file} />
      )}
      {revealable && (
        <Dialog
          open={whole}
          onClose={() => setWhole(false)}
          size="full"
          title={<span className="or:font-mono or:text-[13px]">{title}</span>}
        >
          <DiffView items={asItems(wholeFileLines(file))} lang={lang} mode={mode} file={file} />
        </Dialog>
      )}
    </CodeBlock>
  );
}
