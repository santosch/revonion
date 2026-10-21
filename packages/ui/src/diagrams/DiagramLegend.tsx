import type { DiagramNode } from "@onion-review/schema";

/** Explains the outline colours, instead of labelling every node. */
export function DiagramLegend({ nodes }: { nodes: DiagramNode[] }) {
  const changes = new Set(nodes.map((n) => n.change));
  if (!changes.has("added") && !changes.has("modified")) return null;
  const linked = nodes.some((n) => n.groupId);
  return (
    <p className="or:flex or:flex-wrap or:items-center or:gap-x-4 or:gap-y-1 or:text-xs or:text-muted">
      {changes.has("added") && (
        <span className="or:inline-flex or:items-center or:gap-1.5">
          <span className="or:size-2.5 or:rounded-sm or:border-2 or:border-accent" /> new in this PR
        </span>
      )}
      {changes.has("modified") && (
        <span className="or:inline-flex or:items-center or:gap-1.5">
          <span className="or:size-2.5 or:rounded-sm or:border-2 or:border-routine" /> changed
        </span>
      )}
      <span className="or:inline-flex or:items-center or:gap-1.5">
        <span className="or:size-2.5 or:rounded-sm or:border or:border-subtle" /> untouched
      </span>
      {linked && <span>Click a box to open its group.</span>}
    </p>
  );
}
