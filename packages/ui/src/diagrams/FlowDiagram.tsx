import { useId, useMemo } from "react";
import { cx } from "../util";
import { basisPath, layoutFlow, type FlowDiagram as FlowDiagramData } from "./geometry";
import { Markers, NodeLink, NodeShape } from "./parts";
import { LINK_STROKE, MIN_SCALE } from "./styles";

/** Boxes and arrows, laid out by dagre. Nodes with a group open it on click. */
export function FlowDiagram({
  diagram,
  onOpenGroup,
}: {
  diagram: FlowDiagramData;
  onOpenGroup?: (groupId: string) => void;
}) {
  const id = useId().replaceAll(":", "");
  const result = useMemo(() => layoutFlow(diagram), [diagram]);
  return (
    <svg
      viewBox={`0 0 ${result.width} ${result.height}`}
      // Never smaller than readable: a wide diagram scrolls sideways instead.
      style={{ maxWidth: result.width, minWidth: result.width * MIN_SCALE }}
      className="or:h-auto or:w-full"
      role="img"
      aria-label={diagram.title}
    >
      <Markers id={id} />
      {result.edges.map(({ edge, points, x, y }) => (
        <g key={`${edge.from}->${edge.to}`}>
          <path
            d={basisPath(points ?? [])}
            fill="none"
            strokeDasharray={edge.change === "removed" ? "4 3" : undefined}
            markerEnd={`url(#${id}-${edge.change})`}
            className={cx(LINK_STROKE[edge.change], "or:stroke-[1.5]")}
          />
          {edge.label && x !== undefined && y !== undefined && (
            <text
              x={x}
              y={y + 4}
              textAnchor="middle"
              className="or:fill-muted or:text-[11px]"
              paintOrder="stroke"
              stroke="var(--orv-canvas)"
              strokeWidth={4}
            >
              {edge.label}
            </text>
          )}
        </g>
      ))}
      {result.nodes.map(({ node, x = 0, y = 0, width, height }) => (
        <NodeLink key={node.id} node={node} onOpenGroup={onOpenGroup}>
          <NodeShape node={node} x={x} y={y} width={width} height={height} />
        </NodeLink>
      ))}
    </svg>
  );
}
