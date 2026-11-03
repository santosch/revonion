import { describe, expect, it } from "vitest";
import { fitView, MAX_SCALE, MIN_SCALE, panBy, wheelFactor, zoomAt } from "../src/primitives/zoom";

describe("fitView", () => {
  it("shrinks large content into the frame, centred, with room around it", () => {
    const view = fitView({ width: 2000, height: 1000 }, { width: 1064, height: 600 }, { padding: 32 });
    expect(view.scale).toBe(0.5);
    expect(view.x).toBe(32);
    expect(view.y).toBe(50);
  });

  it("doesn't blow small content up past maxScale", () => {
    expect(fitView({ width: 100, height: 50 }, { width: 1000, height: 800 }).scale).toBe(1);
    expect(fitView({ width: 100, height: 50 }, { width: 1000, height: 800 }, { maxScale: 2 }).scale).toBe(2);
  });

  it("keeps content without a size where it is", () => {
    expect(fitView({ width: 0, height: 0 }, { width: 1000, height: 800 })).toEqual({ x: 0, y: 0, scale: 1 });
  });
});

describe("zoomAt", () => {
  it("keeps the point under the pointer in place", () => {
    const view = { x: 10, y: 20, scale: 1 };
    const at = { x: 110, y: 220 };
    const zoomed = zoomAt(view, 2, at);
    expect(zoomed.scale).toBe(2);
    // The content point under `at` was (100, 200); it stays under `at`.
    expect(zoomed.x + 100 * zoomed.scale).toBe(at.x);
    expect(zoomed.y + 200 * zoomed.scale).toBe(at.y);
  });

  it("stays within the scale limits", () => {
    expect(zoomAt({ x: 0, y: 0, scale: 1 }, 100, { x: 0, y: 0 }).scale).toBe(MAX_SCALE);
    expect(zoomAt({ x: 0, y: 0, scale: 1 }, 0.001, { x: 0, y: 0 }).scale).toBe(MIN_SCALE);
  });
});

describe("panBy and wheelFactor", () => {
  it("moves the view", () => {
    expect(panBy({ x: 1, y: 2, scale: 3 }, 10, -5)).toEqual({ x: 11, y: -3, scale: 3 });
  });

  it("zooms in on scrolling up and out on scrolling down, by a bounded step", () => {
    expect(wheelFactor(-100)).toBeGreaterThan(1);
    expect(wheelFactor(100)).toBeLessThan(1);
    expect(wheelFactor(-1000)).toBe(wheelFactor(-60));
  });
});
