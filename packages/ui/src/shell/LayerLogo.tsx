import type { LayerId } from "@revonion/schema";

// The logo is the onion: the outer ring is the big picture, the middle ring the structure, the eye
// the details. Only the layer you're on has its colour; on the submit page (null) all three do.

const COLOURS: Record<LayerId, string> = {
  "big-picture": "#22c55e",
  "architecture": "#14b8a6",
  "details": "#3b82f6",
};

/** The colour of a layer's part: its own on that layer, else the muted line colour. */
const tint = (part: LayerId, current: LayerId | null) =>
  current === null || current === part ? COLOURS[part] : "var(--orv-line-strong)";

export function LayerLogo({ layer, className }: { layer: LayerId | null; className?: string }) {
  const style = { transition: "stroke 300ms, fill 300ms" };
  return (
    <svg viewBox="0 0 256 256" className={className} role="img" aria-label="Revonion">
      <g fill="none" strokeLinecap="round" strokeWidth={16}>
        <path
          d="M17.4 100.4A114 114 0 0 1 238.6 100.4M238.6 155.6A114 114 0 0 1 17.4 155.6"
          stroke={tint("big-picture", layer)}
          style={style}
        />
        <path
          d="M37.8 100.0A96 82 0 0 1 218.2 100.0M218.2 156.0A96 82 0 0 1 37.8 156.0"
          stroke={tint("architecture", layer)}
          style={style}
        />
        <path
          d="M50 128Q128 46 206 128Q128 210 50 128Z"
          stroke={tint("details", layer)}
          strokeLinejoin="round"
          style={style}
        />
      </g>
      <circle cx="128" cy="128" r="22" fill={tint("details", layer)} style={style} />
    </svg>
  );
}
