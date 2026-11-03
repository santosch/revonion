import { useId, useMemo, useRef } from "react";
import { cx } from "../util";
import { basisPath, layoutFlow, type FlowDiagram as FlowDiagramData } from "./geometry";
import { Markers, NodeLink, NodeShape } from "./parts";
import { LINK_STROKE, MIN_SCALE } from "./styles";
import { useWidth } from "./useWidth";

/**
 * Boxes and arrows, laid out by dagre. Nodes with a group open it on click. A left-to-right flow
 * that doesn't fit the width is laid out top to bottom instead, when that's narrower. `natural`
 * draws it at its own size, as laid out, for a view that zooms.
 */
export function FlowDiagram({
  diagram,
  onOpenGroup,
  natural = false,
}: {
  diagram: FlowDiagramData;
  onOpenGroup?: ((groupId: string) => void) | undefined;
  natural?: boolean;
}) {
  const id = useId().replaceAll(":", "");
  const frame = useRef<HTMLDivElement>(null);
  const available = useWidth(frame);
  const layouts = useMemo(
    () => ({
      asked: layoutFlow(diagram),
      down: diagram.direction === "LR" ? layoutFlow({ ...diagram, direction: "TB" }) : undefined,
    }),
    [diagram]
  );
  const tooWide = !natural && available !== null && layouts.asked.width * MIN_SCALE > available;
  const result = tooWide && layouts.down && layouts.down.width < layouts.asked.width ? layouts.down : layouts.asked;
  return (
    <div ref={frame}>
      <svg
        viewBox={`0 0 ${result.width} ${result.height}`}
        // Never smaller than readable: a wide diagram scrolls sideways instead.
        style={
          natural
            ? { width: result.width, height: result.height }
            : { maxWidth: result.width, minWidth: result.width * MIN_SCALE }
        }
        className={natural ? "or:max-w-none" : "or:h-auto or:w-full"}
        role="group"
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
    </div>
  );
}
