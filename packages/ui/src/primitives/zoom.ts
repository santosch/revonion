// Pan and zoom as pure math: a view places content of a known size in a frame, moved by (x, y) and
// scaled from its top left corner. Positions are in the frame's pixels.

export interface View {
  x: number;
  y: number;
  scale: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export const MIN_SCALE = 0.1;
export const MAX_SCALE = 8;

const clampScale = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

/**
 * The content as large as fits the frame with room around it, centred, but never larger than
 * `maxScale` (a small image isn't blown up past its own pixels).
 */
export function fitView(content: Size, frame: Size, { padding = 32, maxScale = 1 } = {}): View {
  if (content.width <= 0 || content.height <= 0) return { x: 0, y: 0, scale: 1 };
  const room = { width: Math.max(1, frame.width - 2 * padding), height: Math.max(1, frame.height - 2 * padding) };
  const scale = clampScale(Math.min(maxScale, room.width / content.width, room.height / content.height));
  return {
    x: (frame.width - content.width * scale) / 2,
    y: (frame.height - content.height * scale) / 2,
    scale,
  };
}

/** Zoomed by `factor`, keeping the content under `at` where it is. */
export function zoomAt(view: View, factor: number, at: Point): View {
  const scale = clampScale(view.scale * factor);
  const applied = scale / view.scale;
  return { x: at.x - (at.x - view.x) * applied, y: at.y - (at.y - view.y) * applied, scale };
}

export function panBy(view: View, dx: number, dy: number): View {
  return { ...view, x: view.x + dx, y: view.y + dy };
}

/** How much one step of the wheel (in pixels of delta) zooms: smooth for trackpads, firm for mice. */
export const wheelFactor = (deltaY: number) => Math.exp(-Math.max(-60, Math.min(60, deltaY)) * 0.01);
