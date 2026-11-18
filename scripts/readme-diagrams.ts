// Draws the README's diagrams as SVG, in the app's colours, once for a light and once for a dark
// GitHub: docs/images/<name>-light.svg and -dark.svg. Run `pnpm diagrams` after changing the flow.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = join(import.meta.dirname, "..", "docs", "images");

interface Palette {
  canvas: string;
  surface: string;
  sunken: string;
  line: string;
  fg: string;
  muted: string;
  subtle: string;
  accent: string;
  agent: string;
  agentSoft: string;
  needs: string;
  routine: string;
  trivial: string;
  harmless: string;
}

// The app's tokens (packages/ui/src/styles.css); agents get the logo's teal.
const LIGHT: Palette = {
  canvas: "#fafafa",
  surface: "#ffffff",
  sunken: "#f4f4f5",
  line: "#e4e4e7",
  fg: "#18181b",
  muted: "#52525b",
  subtle: "#a1a1aa",
  accent: "#2563eb",
  agent: "#0d9488",
  agentSoft: "#f0fdfa",
  needs: "#e11d48",
  routine: "#eab308",
  trivial: "#c5aa59",
  harmless: "#a1a1aa",
};
const DARK: Palette = {
  canvas: "#0d1117",
  surface: "#1b1b1e",
  sunken: "#161618",
  line: "#2f2f35",
  fg: "#e4e4e7",
  muted: "#a1a1aa",
  subtle: "#71717a",
  accent: "#60a5fa",
  agent: "#2dd4bf",
  agentSoft: "#10221f",
  needs: "#fb7185",
  routine: "#facc15",
  trivial: "#b59e47",
  harmless: "#71717a",
};

const FONT = `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

interface Card {
  x: number;
  y: number;
  w: number;
  h: number;
  /** A small label above the title: what kind of step it is. */
  eyebrow?: string;
  title: string;
  lines?: string[];
  kind?: "step" | "agent" | "you";
  /** A coloured bar on the left, like a group's triage in the app. */
  bar?: string;
  /** The title's size (default 15). */
  titleSize?: number;
}

function card(p: Palette, c: Card): string {
  const kind = c.kind ?? "step";
  const stroke = kind === "you" ? p.accent : kind === "agent" ? p.agent : p.line;
  const fill = kind === "agent" ? p.agentSoft : p.surface;
  const eyebrowColour = kind === "you" ? p.accent : kind === "agent" ? p.agent : p.subtle;
  const left = c.x + (c.bar ? 22 : 16);
  let y = c.y + 26;
  const parts = [
    `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="${kind === "you" ? 2 : 1}"/>`,
  ];
  if (c.bar) parts.push(`<rect x="${c.x}" y="${c.y}" width="5" height="${c.h}" rx="2.5" fill="${c.bar}"/>`);
  if (c.eyebrow) {
    parts.push(
      `<text x="${left}" y="${y}" font-size="10.5" font-weight="700" letter-spacing="0.9" fill="${eyebrowColour}">${esc(c.eyebrow.toUpperCase())}</text>`
    );
    y += 21;
  }
  parts.push(
    `<text x="${left}" y="${y}" font-size="${c.titleSize ?? 15}" font-weight="600" fill="${p.fg}">${esc(c.title)}</text>`
  );
  for (const line of c.lines ?? []) {
    y += 19;
    parts.push(`<text x="${left}" y="${y}" font-size="12.5" fill="${p.muted}">${esc(line)}</text>`);
  }
  return parts.join("");
}

function arrow(p: Palette, x1: number, y1: number, x2: number, y2: number): string {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const head = (a: number) => `${x2 - 7 * Math.cos(angle + a)},${y2 - 7 * Math.sin(angle + a)}`;
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${p.subtle}" stroke-width="1.5"/><polygon points="${x2},${y2} ${head(0.45)} ${head(-0.45)}" fill="${p.subtle}"/>`;
}

function svg(p: Palette, w: number, h: number, body: string[]): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family='${FONT}'><rect width="${w}" height="${h}" rx="14" fill="${p.canvas}"/>${body.join("")}</svg>\n`;
}

/** How a review is made: from a pull request, through the agents, to the reviewer. */
function flow(p: Palette): string {
  const W = 920;
  const body: string[] = [];
  // 1 · The PR, the engine, the map.
  const top = 24;
  const cw = 270;
  const gap = (W - 48 - 3 * cw) / 2;
  const col = (i: number) => 24 + i * (cw + gap);
  body.push(
    card(p, {
      x: col(0),
      y: top,
      w: cw,
      h: 112,
      eyebrow: "Your pull request",
      title: "Thousands of changed lines",
      lines: ["much of it written by AI,", "too much to read line by line"],
    }),
    card(p, {
      x: col(1),
      y: top,
      w: cw,
      h: 112,
      eyebrow: "Engine · no AI",
      title: "Proves what's harmless",
      lines: ["lockfiles, generated code, pure", "formatting: checked, never guessed"],
    }),
    card(p, {
      x: col(2),
      y: top,
      w: cw,
      h: 112,
      kind: "agent",
      eyebrow: "Agent · map",
      title: "Finds the story",
      lines: ["groups the PR into slices that", "read in order · should it exist?"],
    }),
    arrow(p, col(0) + cw + 4, top + 56, col(1) - 4, top + 56),
    arrow(p, col(1) + cw + 4, top + 56, col(2) - 4, top + 56)
  );

  // 2 · The agents, side by side, each with one question.
  const teamY = top + 112 + 44;
  const teamH = 166;
  body.push(
    `<rect x="24" y="${teamY}" width="${W - 48}" height="${teamH}" rx="12" fill="none" stroke="${p.agent}" stroke-width="1" stroke-dasharray="5 4"/>`,
    `<text x="44" y="${teamY + 28}" font-size="12" font-weight="700" letter-spacing="0.9" fill="${p.agent}">AGENT TEAM · IN PARALLEL · READ-ONLY ACCESS TO THE REPOSITORY</text>`,
    arrow(p, col(2) + cw / 2, top + 112 + 4, col(2) + cw / 2, teamY - 4)
  );
  const agents: [string, string, string, string][] = [
    ["Investigators", "What could go wrong?", "one per group, every group", "deep: ~30 tool calls each"],
    ["Pattern scout", "What will others copy?", "the whole PR against the", "rest of the repository"],
    ["Evidence auditor", "What proves it works?", "tests, checks, screenshots,", "and what nothing proves"],
    ["Feedback checker", "Were comments fixed?", "earlier review threads,", "checked against new code"],
  ];
  const aw = (W - 48 - 32 - 3 * 14) / 4;
  agents.forEach(([name, question, a, b], i) => {
    body.push(
      card(p, {
        x: 40 + i * (aw + 14),
        y: teamY + 44,
        w: aw,
        h: 106,
        kind: "agent",
        eyebrow: name,
        titleSize: 13.5,
        title: question,
        lines: [a, b],
      })
    );
  });

  // 3 · The editor and the reviewer.
  const lowY = teamY + teamH + 44;
  const ew = 400;
  const ex = 24;
  const yx = W - 24 - ew;
  body.push(
    arrow(p, ex + ew / 2, teamY + teamH + 4, ex + ew / 2, lowY - 4),
    card(p, {
      x: ex,
      y: lowY,
      w: ew,
      h: 112,
      kind: "agent",
      eyebrow: "Agent · editor",
      title: "One decision per real choice",
      lines: ["merges what the team raised, drops noise,", "turns small things into ready-to-send comments"],
    }),
    arrow(p, ex + ew + 6, lowY + 56, yx - 6, lowY + 56),
    card(p, {
      x: yx,
      y: lowY,
      w: ew,
      h: 112,
      kind: "you",
      eyebrow: "You",
      title: "Only the calls that need you",
      lines: ["in story order, each with its code and options;", "your answers become comments on GitHub"],
    })
  );
  return svg(p, W, lowY + 112 + 24, body);
}

/** What the reviewer goes through: the big picture, the groups by attention, the end. */
function walk(p: Palette): string {
  const W = 920;
  const y = 24;
  const body: string[] = [];
  const big = { x: 24, w: 170 };
  const groups = { x: big.x + big.w + 36, w: 360 };
  const end = { x: groups.x + groups.w + 36, w: W - 24 - (groups.x + groups.w + 36) };
  body.push(
    card(p, {
      x: big.x,
      y,
      w: big.w,
      h: 190,
      eyebrow: "First",
      title: "Big picture",
      lines: ["the PR's own words,", "where code and text", "disagree, should it", "exist at all?"],
    }),
    arrow(p, big.x + big.w + 6, y + 95, groups.x - 6, y + 95),
    `<text x="${groups.x}" y="${y + 12}" font-size="10.5" font-weight="700" letter-spacing="0.9" fill="${p.subtle}">THEN EACH GROUP, IN STORY ORDER</text>`
  );
  const levels: [string, string, string][] = [
    [p.needs, "Needs you", "decide: its decisions, then its code"],
    [p.routine, "Routine", "know what goes on: one page"],
    [p.trivial, "Trivial", "texts and renames: one page"],
  ];
  levels.forEach(([bar, title, line], i) => {
    body.push(card(p, { x: groups.x, y: y + 24 + i * 56, w: groups.w, h: 48, bar, title: "", lines: [] }));
    body.push(
      `<text x="${groups.x + 22}" y="${y + 24 + i * 56 + 29}" font-size="14" font-weight="600" fill="${p.fg}">${esc(title)}</text>`,
      `<text x="${groups.x + 120}" y="${y + 24 + i * 56 + 29}" font-size="12.5" fill="${p.muted}">${esc(line)}</text>`
    );
  });
  body.push(arrow(p, groups.x + groups.w + 6, y + 95, end.x - 6, y + 95));
  body.push(
    card(p, {
      x: end.x,
      y,
      w: end.w,
      h: 87,
      bar: p.harmless,
      eyebrow: "Last",
      title: "Proven harmless",
      lines: ["skim, or skip"],
    }),
    card(p, {
      x: end.x,
      y: y + 103,
      w: end.w,
      h: 87,
      kind: "you",
      eyebrow: "Done",
      title: "Submit to GitHub",
      lines: ["approve or request changes"],
    })
  );
  return svg(p, W, y + 190 + 24, body);
}

mkdirSync(OUT, { recursive: true });
for (const [name, draw] of [
  ["flow", flow],
  ["walk", walk],
] as const) {
  writeFileSync(join(OUT, `${name}-light.svg`), draw(LIGHT));
  writeFileSync(join(OUT, `${name}-dark.svg`), draw(DARK));
}
process.stdout.write(`Wrote the README's diagrams to ${OUT}\n`);
