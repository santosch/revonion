import type { Anchor } from "@onion-review/schema";
import { ArrowRight } from "lucide-react";
import { CodeBlock } from "../code/CodeBlock";
import { DiffView } from "../code/DiffView";
import { asItems } from "../code/items";
import { anchorExcerpt, parsePatch, snippetLines } from "../model/diff";
import { languageFor } from "../model/language";
import { groupOf } from "../model/path";
import { useReview } from "../state/context";

const range = (anchor: Anchor) =>
  anchor.startLine === anchor.endLine ? `${anchor.startLine}` : `${anchor.startLine}–${anchor.endLine}`;

/** The code an anchor points at, with a little context, and a way to its group's page. */
export function AnchorExcerpt({ anchor }: { anchor: Anchor }) {
  const { model, step, diffMode, goToGroup } = useReview();
  const ref = anchor.hunkId ? model.hunkById.get(anchor.hunkId) : undefined;
  const group = anchor.hunkId ? model.groupByHunk.get(anchor.hunkId) : undefined;
  const title = `${anchor.path}:${range(anchor)}`;
  // A link to the group only helps from somewhere else.
  const onGroupPage = group !== undefined && groupOf(step) === group.id;
  const action =
    group && !onGroupPage ? (
      <button
        type="button"
        onClick={() => goToGroup(group.id, "details")}
        className="or:inline-flex or:items-center or:gap-1 or:text-accent or:hover:underline or:transition-colors"
      >
        {group.title} <ArrowRight className="or:size-3" aria-hidden />
      </button>
    ) : undefined;

  if (ref) {
    return (
      <CodeBlock title={title} action={action}>
        <DiffView
          items={asItems(anchorExcerpt(parsePatch(ref.hunk), anchor))}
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
          items={asItems(anchorExcerpt(snippetLines(anchor.snippet), { ...anchor, side: "new" }))}
          lang={languageFor(anchor.snippet.path, anchor.snippet.language)}
          mode="plain"
          commentPath={anchor.snippet.path}
          plainSide={anchor.snippet.ref === "base" ? "old" : "new"}
        />
      </CodeBlock>
    );
  }
  return <p className="or:font-mono or:text-xs or:text-muted">{title}</p>;
}
