import type { Anchor, Hunk } from "@revonion/schema";
import { ArrowRight, ChevronsUpDown } from "lucide-react";
import { useState } from "react";
import { CodeBlock } from "../code/CodeBlock";
import { DiffView } from "../code/DiffView";
import { FileDiff } from "../code/FileDiff";
import { asItems, type DiffItem } from "../code/items";
import { anchorExcerpt, parsePatch, snippetLines } from "../model/diff";
import { canReveal } from "../model/file-view";
import { languageFor } from "../model/language";
import { groupOf } from "../model/path";
import { FULL_BLEED } from "../primitives/layout";
import { useReview } from "../state/context";
import { cx } from "../util";

const range = (anchor: Anchor) =>
  anchor.startLine === anchor.endLine ? `${anchor.startLine}` : `${anchor.startLine}–${anchor.endLine}`;

/**
 * The code an anchor points at, with a little context, and a way to its group's page. Code of the
 * PR opens up to its whole change, with the lines around it and the whole file.
 */
export function AnchorExcerpt({ anchor }: { anchor: Anchor }) {
  const { model, step, diffMode, goToGroup } = useReview();
  const [wide, setWide] = useState(false);
  const ref = anchor.hunkId ? model.hunkById.get(anchor.hunkId) : undefined;
  const group = anchor.hunkId ? model.groupByHunk.get(anchor.hunkId) : undefined;
  const title = `${anchor.path}:${range(anchor)}`;
  // A link to the group only helps from somewhere else.
  const onGroupPage = group !== undefined && groupOf(step) === group.id;
  const action =
    group && !onGroupPage ? (
      <button
        type="button"
        onClick={() => goToGroup(group.id)}
        className="rv:inline-flex rv:items-center rv:gap-1 rv:text-accent rv:transition-colors rv:hover:underline"
      >
        {group.title} <ArrowRight className="rv:size-3" aria-hidden />
      </button>
    ) : undefined;

  // What the excerpt opens up to: its change in its file, or, for lines of a file of the PR that
  // span more than one change (a function the PR changes in places), that file's changes there.
  const prFile = ref?.file ?? model.bundle.files.find((f) => f.path === anchor.path);
  const opens = ref
    ? { file: ref.file, hunks: [ref.hunk] }
    : prFile && anchor.snippet && canReveal(prFile)
      ? { file: prFile, hunks: hunksAround(prFile.hunks, anchor) }
      : null;

  if (opens && wide) {
    return (
      <div className={cx(FULL_BLEED, "rv:border-y rv:border-line")}>
        <FileDiff
          file={opens.file}
          hunks={opens.hunks}
          mode={diffMode}
          onCollapse={() => setWide(false)}
          describeOther={(hunk) => {
            const owner = model.groupByHunk.get(hunk.id);
            return owner ? `Changed lines from “${owner.title}”` : "Changed lines from another group";
          }}
        />
      </div>
    );
  }
  const around = (key: string): DiffItem[] =>
    opens
      ? [
          {
            kind: "row",
            key,
            content: "Show the lines around it",
            icon: <ChevronsUpDown className="rv:size-3.5" aria-hidden />,
            onClick: () => setWide(true),
          },
        ]
      : [];

  if (ref) {
    return (
      <CodeBlock title={title} action={action}>
        <DiffView
          items={[...around("before"), ...asItems(anchorExcerpt(parsePatch(ref.hunk), anchor)), ...around("after")]}
          lang={languageFor(ref.file.path, ref.file.language)}
          mode={diffMode}
          file={ref.file}
          commentPath={ref.file.path}
        />
      </CodeBlock>
    );
  }
  if (anchor.snippet) {
    return (
      <CodeBlock title={title} action={action}>
        <DiffView
          items={[
            ...around("before"),
            ...asItems(anchorExcerpt(snippetLines(anchor.snippet), { ...anchor, side: "new" })),
            ...around("after"),
          ]}
          lang={languageFor(anchor.snippet.path, anchor.snippet.language)}
          mode="plain"
          commentPath={anchor.snippet.path}
          plainSide={anchor.snippet.ref === "base" ? "old" : "new"}
        />
      </CodeBlock>
    );
  }
  return <p className="rv:font-mono rv:text-xs rv:text-muted">{title}</p>;
}

/** The changes of a file within an anchor's lines (on its side); all of the file's when none is. */
function hunksAround(hunks: Hunk[], anchor: Anchor): Hunk[] {
  const within = hunks.filter((h) => {
    const [start, count] = anchor.side === "old" ? [h.oldStart, h.oldLines] : [h.newStart, h.newLines];
    return start <= anchor.endLine && start + count - 1 >= anchor.startLine;
  });
  return within.length > 0 ? within : hunks;
}
