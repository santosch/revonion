import type { DiagramNode, Visual } from "@onion-review/schema";
import { Graph, layout } from "@dagrejs/dagre";
import { useId, useMemo, type KeyboardEvent } from "react";
import { useReview } from "../context";
import { cx } from "../util";

// Diagrams are drawn here rather than by a diagram library: nodes link to groups, colours follow
// the theme, and no heavy (or copyleft) layout engine ships with the UI.

type FlowDiagram = Extract<Visual, { kind: "flow-diagram" }>;
type SequenceDiagram = Extract<Visual, { kind: "sequence-diagram" }>;
type Point = { x: number; y: number };

const CHAR_WIDTH = 7;
const NODE_HEIGHT = 40;
const textWidth = (text: string) => text.length * CHAR_WIDTH;

const NODE_STROKE: Record<DiagramNode["change"], string> = {
  added: "or:stroke-accent",
  modified: "or:stroke-routine",
  unchanged: "or:stroke-subtle",
};

const LINK_STROKE = {
  added: "or:stroke-accent",
  removed: "or:stroke-needs",
  unchanged: "or:stroke-subtle",
} as const;

const LINK_FILL = {
  added: "or:fill-accent",
  removed: "or:fill-needs",
  unchanged: "or:fill-subtle",
} as const;

function useOpenNode() {
  const { openGroup } = useReview();
  return (node: DiagramNode) => {
    if (node.groupId) openGroup(node.groupId, "architecture");
  };
}

function clickable(node: DiagramNode, open: (node: DiagramNode) => void) {
  if (!node.groupId) return {};
  return {
    "role": "button",
    "tabIndex": 0,
    "aria-label": `Open group for ${node.label}`,
    "onClick": () => open(node),
    "onKeyDown": (event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        open(node);
      }
    },
  };
}

/** A node box in one of four shapes, centred on (x, y). */
function NodeShape({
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
  const stroke = cx(NODE_STROKE[node.change], node.change === "unchanged" ? "or:stroke-1" : "or:stroke-2");
  const shape =
    node.shape === "store" ? (
      <path
        d={`M${left},${top + 6} a${width / 2},6 0 0,0 ${width},0 a${width / 2},6 0 0,0 ${-width},0 v${height - 12} a${width / 2},6 0 0,0 ${width},0 v${-(height - 12)}`}
        className={cx("or:fill-surface", stroke)}
      />
    ) : (
      <rect
        x={left}
        y={top}
        width={width}
        height={height}
        rx={node.shape === "actor" ? height / 2 : 8}
        strokeDasharray={node.shape === "external" ? "4 3" : undefined}
        className={cx("or:fill-surface", stroke)}
      />
    );
  return (
    <>
      {shape}
      <text x={x} y={y + 4} textAnchor="middle" className="or:fill-fg or:text-[12px]">
        {node.label}
      </text>
    </>
  );
}

function Markers({ id }: { id: string }) {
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

/** A smooth path through dagre's edge points (the B-spline of d3's curveBasis). */
function basisPath(points: Point[]): string {
  const [first, second] = points;
  if (!first) return "";
  if (!second || points.length === 2) return points.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ");
  const parts = [`M${first.x},${first.y}`, `L${(5 * first.x + second.x) / 6},${(5 * first.y + second.y) / 6}`];
  const bezier = (p0: Point, p1: Point, p: Point) =>
    parts.push(
      `C${(2 * p0.x + p1.x) / 3},${(2 * p0.y + p1.y) / 3} ${(p0.x + 2 * p1.x) / 3},${(p0.y + 2 * p1.y) / 3} ${(p0.x + 4 * p1.x + p.x) / 6},${(p0.y + 4 * p1.y + p.y) / 6}`
    );
  for (let i = 2; i < points.length; i++) bezier(points[i - 2]!, points[i - 1]!, points[i]!);
  const last = points.at(-1)!;
  bezier(points.at(-2)!, last, last);
  parts.push(`L${last.x},${last.y}`);
  return parts.join(" ");
}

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

function layoutFlow(diagram: FlowDiagram) {
  const graph = new Graph<
    {
      rankdir: string;
      nodesep: number;
      ranksep: number;
      marginx: number;
      marginy: number;
      width?: number;
      height?: number;
    },
    { width: number; height: number; x?: number; y?: number },
    { width: number; height: number; labelpos: "c"; x?: number; y?: number; points?: Point[] }
  >();
  graph.setGraph({ rankdir: diagram.direction, nodesep: 28, ranksep: 80, marginx: 16, marginy: 20 });
  graph.setDefaultEdgeLabel(() => ({ width: 0, height: 0, labelpos: "c" }));
  for (const node of diagram.nodes) {
    graph.setNode(node.id, { width: Math.max(96, textWidth(node.label) + 28), height: NODE_HEIGHT });
  }
  for (const edge of diagram.edges) {
    graph.setEdge(edge.from, edge.to, {
      width: edge.label ? textWidth(edge.label) * 0.9 + 10 : 0,
      height: edge.label ? 18 : 0,
      labelpos: "c",
    });
  }
  layout(graph);
  const size = graph.graph();
  return {
    width: size.width ?? 0,
    height: size.height ?? 0,
    nodes: diagram.nodes.map((node) => ({ node, ...graph.node(node.id) })),
    edges: diagram.edges.map((edge) => ({ edge, ...graph.edge(edge.from, edge.to) })),
  };
}

export function FlowDiagramView({ diagram }: { diagram: FlowDiagram }) {
  const id = useId().replaceAll(":", "");
  const open = useOpenNode();
  const result = useMemo(() => layoutFlow(diagram), [diagram]);
  return (
    <svg
      viewBox={`0 0 ${result.width} ${result.height}`}
      style={{ maxWidth: result.width }}
      className="or:mx-auto or:h-auto or:w-full"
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
        <g
          key={node.id}
          {...clickable(node, open)}
          className={cx(node.groupId && "or:cursor-pointer or:hover:opacity-80")}
        >
          <NodeShape node={node} x={x} y={y} width={width} height={height} />
        </g>
      ))}
    </svg>
  );
}

const HEADER_TOP = 18;
const FIRST_MESSAGE = 92;
const ROW = 46;

export function SequenceDiagramView({ diagram }: { diagram: SequenceDiagram }) {
  const id = useId().replaceAll(":", "");
  const open = useOpenNode();
  const longest = Math.max(
    ...diagram.participants.map((p) => textWidth(p.label) + 40),
    ...diagram.messages.map((m) => textWidth(m.label) * 0.9 + 24)
  );
  const column = Math.max(150, longest);
  const width = diagram.participants.length * column;
  const height = FIRST_MESSAGE + diagram.messages.length * ROW;
  const xOf = new Map(diagram.participants.map((p, i) => [p.id, i * column + column / 2]));

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ maxWidth: width }}
      className="or:mx-auto or:h-auto or:w-full"
      role="img"
      aria-label={diagram.title}
    >
      <Markers id={id} />
      {diagram.participants.map((participant) => {
        const x = xOf.get(participant.id) ?? 0;
        return (
          <line
            key={`life-${participant.id}`}
            x1={x}
            x2={x}
            y1={HEADER_TOP + NODE_HEIGHT}
            y2={height - 8}
            strokeDasharray="3 4"
            className="or:stroke-line"
          />
        );
      })}
      {diagram.messages.map((message, i) => {
        const y = FIRST_MESSAGE + i * ROW;
        const x1 = xOf.get(message.from) ?? 0;
        const x2 = xOf.get(message.to) ?? 0;
        const marker = message.style === "async" ? `url(#${id}-open)` : `url(#${id}-${message.change})`;
        const self = x1 === x2;
        return (
          <g key={`${message.from}-${message.to}-${message.label}`}>
            {self ? (
              <path
                d={`M${x1},${y - 8} h30 v16 h-28`}
                fill="none"
                markerEnd={marker}
                className={cx(LINK_STROKE[message.change], "or:stroke-[1.5]")}
              />
            ) : (
              <line
                x1={x1}
                x2={x2 + (x2 > x1 ? -2 : 2)}
                y1={y}
                y2={y}
                strokeDasharray={message.style === "return" ? "5 4" : undefined}
                markerEnd={marker}
                className={cx(LINK_STROKE[message.change], "or:stroke-[1.5]")}
              />
            )}
            <text
              x={self ? x1 + 36 : (x1 + x2) / 2}
              y={self ? y + 4 : y - 7}
              textAnchor={self ? "start" : "middle"}
              className={cx(
                "or:text-[11px]",
                message.change === "added" ? "or:fill-fg" : "or:fill-muted",
                message.change === "removed" && "or:line-through"
              )}
            >
              {message.label}
            </text>
          </g>
        );
      })}
      {diagram.participants.map((participant) => {
        const x = xOf.get(participant.id) ?? 0;
        const boxWidth = Math.min(column - 16, textWidth(participant.label) + 28);
        return (
          <g
            key={participant.id}
            {...clickable(participant, open)}
            className={cx(participant.groupId && "or:cursor-pointer or:hover:opacity-80")}
          >
            <NodeShape
              node={participant}
              x={x}
              y={HEADER_TOP + NODE_HEIGHT / 2}
              width={Math.max(84, boxWidth)}
              height={NODE_HEIGHT}
            />
          </g>
        );
      })}
    </svg>
  );
}
