import type { DiagramNode } from "@onion-review/schema";
import type { KeyboardEvent, ReactNode } from "react";
import { cx } from "../util";

const NODE_STROKE: Record<DiagramNode["change"], string> = {
  added: "or:stroke-accent or:stroke-2",
  modified: "or:stroke-routine or:stroke-2",
  unchanged: "or:stroke-subtle or:stroke-1",
};

const LINK_FILL = {
  added: "or:fill-accent",
  removed: "or:fill-needs",
  unchanged: "or:fill-subtle",
} as const;

/** A node box in one of four shapes, centred on (x, y). */
export function NodeShape({
  node,
  x,
  y,
  width,
  height,
}: {
  node: DiagramNode;
  x: number;
  y: number;
  width: number;
  height: number;
}) {
  const left = x - width / 2;
  const top = y - height / 2;
  return (
    <>
      {node.shape === "store" ? (
        <path
          d={`M${left},${top + 6} a${width / 2},6 0 0,0 ${width},0 a${width / 2},6 0 0,0 ${-width},0 v${height - 12} a${width / 2},6 0 0,0 ${width},0 v${-(height - 12)}`}
          className={cx("or:fill-surface", NODE_STROKE[node.change])}
        />
      ) : (
        <rect
          x={left}
          y={top}
          width={width}
          height={height}
          rx={node.shape === "actor" ? height / 2 : 8}
          strokeDasharray={node.shape === "external" ? "4 3" : undefined}
          className={cx("or:fill-surface", NODE_STROKE[node.change])}
        />
      )}
      <text x={x} y={y + 4} textAnchor="middle" className="or:fill-fg or:text-[12px]">
        {node.label}
      </text>
    </>
  );
}

/** A node that opens its group when it has one: clickable and keyboard-reachable. */
export function NodeLink({
  node,
  onOpenGroup,
  children,
}: {
  node: DiagramNode;
  onOpenGroup?: ((groupId: string) => void) | undefined;
  children: ReactNode;
}) {
  const groupId = node.groupId;
  if (!groupId || !onOpenGroup) return <g>{children}</g>;
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`Open ${node.label}`}
      onClick={() => onOpenGroup(groupId)}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          onOpenGroup(groupId);
        }
      }}
      className="or:cursor-pointer or:transition-opacity or:hover:opacity-75"
    >
      {children}
    </g>
  );
}

/** Arrow heads, one per link colour, plus an open one for async messages. */
export function Markers({ id }: { id: string }) {
  return (
    <defs>
      {(["added", "removed", "unchanged"] as const).map((change) => (
        <marker
          key={change}
          id={`${id}-${change}`}
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M0,0 L10,5 L0,10 z" className={LINK_FILL[change]} />
        </marker>
      ))}
      <marker
        id={`${id}-open`}
        viewBox="0 0 10 10"
        refX="9"
        refY="5"
        markerWidth="7"
        markerHeight="7"
        orient="auto-start-reverse"
      >
        <path d="M0,0 L10,5 L0,10" fill="none" className="or:stroke-subtle or:stroke-[1.5]" />
      </marker>
    </defs>
  );
}
