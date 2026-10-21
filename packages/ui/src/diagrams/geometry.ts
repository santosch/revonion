import { Graph, layout } from "@dagrejs/dagre";
import type { Visual } from "@onion-review/schema";

// Layout for the diagrams the UI draws itself. Text widths are estimated (no DOM measuring), which
// is good enough for short labels.

export type FlowDiagram = Extract<Visual, { kind: "flow-diagram" }>;
export type SequenceDiagram = Extract<Visual, { kind: "sequence-diagram" }>;
export type Point = { x: number; y: number };

export const NODE_HEIGHT = 40;
const CHAR_WIDTH = 7;
export const textWidth = (text: string) => text.length * CHAR_WIDTH;

/** A smooth path through dagre's edge points (the B-spline of d3's curveBasis). */
export function basisPath(points: Point[]): string {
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

type NodeBox = { width: number; height: number; x?: number; y?: number };
type EdgeLabel = { width: number; height: number; labelpos: "c"; x?: number; y?: number; points?: Point[] };

export function layoutFlow(diagram: FlowDiagram) {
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
    NodeBox,
    EdgeLabel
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

export const SEQUENCE = { headerTop: 18, firstMessage: 92, row: 46 } as const;

export function layoutSequence(diagram: SequenceDiagram) {
  const longest = Math.max(
    ...diagram.participants.map((p) => textWidth(p.label) + 40),
    ...diagram.messages.map((m) => textWidth(m.label) * 0.9 + 24)
  );
  const column = Math.max(150, longest);
  return {
    column,
    width: diagram.participants.length * column,
    height: SEQUENCE.firstMessage + diagram.messages.length * SEQUENCE.row,
    xOf: new Map(diagram.participants.map((p, i) => [p.id, i * column + column / 2])),
  };
}
