import type { DiagramNode } from "@revonion/schema";

/** Explains the outline colours of the nodes. */
export function DiagramLegend({ nodes }: { nodes: DiagramNode[] }) {
  const changes = new Set(nodes.map((n) => n.change));
  if (!changes.has("added") && !changes.has("modified")) return null;
  const linked = nodes.some((n) => n.groupId);
  return (
    <p className="rv:flex rv:flex-wrap rv:items-center rv:gap-x-4 rv:gap-y-1 rv:text-xs rv:text-muted">
      {changes.has("added") && (
        <span className="rv:inline-flex rv:items-center rv:gap-1.5">
          <span className="rv:size-2.5 rv:rounded-sm rv:border-2 rv:border-accent" /> new in this PR
        </span>
      )}
      {changes.has("modified") && (
        <span className="rv:inline-flex rv:items-center rv:gap-1.5">
          <span className="rv:size-2.5 rv:rounded-sm rv:border-2 rv:border-routine" /> changed
        </span>
      )}
      <span className="rv:inline-flex rv:items-center rv:gap-1.5">
        <span className="rv:size-2.5 rv:rounded-sm rv:border rv:border-subtle" /> untouched
      </span>
      {linked && <span>Click a box to open its group.</span>}
    </p>
  );
}
