import type { Anchor, ReviewBundle } from "@revonion/schema";

// What a review tells the reviewer about the code, in one shape so runs can be compared: its
// decisions, its warnings and the mismatches between description and code.

export type FindingKind = "decision" | "warning" | "mismatch";

export interface Finding {
  /** Unique across the runs being compared: `r2.d3` is run 2's third decision. */
  id: string;
  run: number;
  kind: FindingKind;
  title: string;
  /** What it says, shortened. */
  text: string;
  /** Where in the code, e.g. `src/cli/spec.ts:62-69`. */
  places: string[];
  /** Decisions: how important the review rated it (0–100). */
  priority?: number;
}

/** The first words of a text, enough to recognise what it is about. */
function shorten(text: string, words = 60): string {
  const all = text.replace(/\s+/g, " ").trim().split(" ");
  return all.length <= words ? all.join(" ") : `${all.slice(0, words).join(" ")} …`;
}

const place = (a: Anchor) => `${a.path}:${a.startLine}${a.endLine !== a.startLine ? `-${a.endLine}` : ""}`;

export function findingsOf(bundle: ReviewBundle, run: number): Finding[] {
  const decisions = bundle.questions.map((q, i): Finding => ({
    id: `r${run}.d${i + 1}`,
    run,
    kind: "decision",
    title: q.title,
    text: shorten(`${q.question} ${q.context} Options: ${q.options.map((o) => o.label).join(" / ")}`),
    places: q.anchors.map(place),
    priority: q.priority,
  }));
  const warnings = bundle.warnings.map((w, i): Finding => ({
    id: `r${run}.w${i + 1}`,
    run,
    kind: "warning",
    title: shorten(w.text, 10),
    text: shorten(w.text),
    places: [place(w.anchor)],
  }));
  const mismatches = bundle.layers.bigPicture.mismatches.map((m, i): Finding => ({
    id: `r${run}.m${i + 1}`,
    run,
    kind: "mismatch",
    title: shorten(m.text, 10),
    text: shorten(m.text),
    places: [],
  }));
  return [...decisions, ...warnings, ...mismatches];
}
