import { useId } from "react";
import { cx } from "../util";
import {
  layoutSequence,
  NODE_HEIGHT,
  SEQUENCE,
  textWidth,
  type SequenceDiagram as SequenceDiagramData,
} from "./geometry";
import { Markers, NodeLink, NodeShape } from "./parts";
import { LINK_STROKE, MIN_SCALE } from "./styles";

/**
 * Participants across the top, messages down the page. Participants with a group open it.
 * `natural` draws it at its own size, for a view that zooms.
 */
export function SequenceDiagram({
  diagram,
  onOpenGroup,
  natural = false,
}: {
  diagram: SequenceDiagramData;
  onOpenGroup?: ((groupId: string) => void) | undefined;
  natural?: boolean;
}) {
  const id = useId().replaceAll(":", "");
  const { column, width, height, xOf } = layoutSequence(diagram);
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      // Never smaller than readable: a wide diagram scrolls sideways instead.
      style={natural ? { width, height } : { maxWidth: width, minWidth: width * MIN_SCALE }}
      className={natural ? "or:max-w-none" : "or:h-auto or:w-full"}
      role="group"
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
            y1={SEQUENCE.headerTop + NODE_HEIGHT}
            y2={height - 8}
            strokeDasharray="3 4"
            className="or:stroke-line-strong"
          />
        );
      })}
      {diagram.messages.map((message, i) => {
        const y = SEQUENCE.firstMessage + i * SEQUENCE.row;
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
      {diagram.participants.map((participant) => (
        <NodeLink key={participant.id} node={participant} onOpenGroup={onOpenGroup}>
          <NodeShape
            node={participant}
            x={xOf.get(participant.id) ?? 0}
            y={SEQUENCE.headerTop + NODE_HEIGHT / 2}
            width={Math.max(84, Math.min(column - 16, textWidth(participant.label) + 28))}
            height={NODE_HEIGHT}
          />
        </NodeLink>
      ))}
    </svg>
  );
}
