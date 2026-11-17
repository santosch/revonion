import type { PassAnswer } from "@revonion/engine";
import type { Anchor, ReviewBundle } from "@revonion/schema";

// What a review tells the reviewer about the code, in one shape so runs can be compared: its
// decisions, its warnings and the mismatches between description and code. And what the passes
// proposed before the edit pass made the review out of it (candidates), to see whether an issue a
// run doesn't raise was never found or found and dropped.

export type FindingKind = "decision" | "warning" | "mismatch" | "candidate";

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

/** A proposal as a pass answered it: a question or a warning, anchored where the pass said. */
interface Proposal {
  title?: string;
  question?: string;
  context?: string;
  text?: string;
  anchors?: { path: string; startLine: number; endLine: number }[];
  anchor?: { path: string; startLine: number; endLine: number };
}

/**
 * The questions and warnings the map, the investigations and the bug hunts proposed: the edit
 * pass's material. `passes` is a run's `passes.json`.
 */
export function candidatesOf(passes: readonly PassAnswer[], run: number): Finding[] {
  const proposals = passes.flatMap((answer) => {
    const output = answer.output as Record<string, Proposal[] | undefined>;
    if (answer.pass === "map") return output.scopeQuestions ?? [];
    if (answer.pass === "investigate") return [...(output.questions ?? []), ...(output.warnings ?? [])];
    if (answer.pass === "hunt") return output.warnings ?? [];
    return [];
  });
  return proposals.map((p, i): Finding => {
    const anchors = [...(p.anchors ?? []), ...(p.anchor ? [p.anchor] : [])];
    return {
      id: `r${run}.c${i + 1}`,
      run,
      kind: "candidate",
      title: p.title ?? shorten(p.text ?? "", 10),
      text: shorten(p.text ?? `${p.question ?? ""} ${p.context ?? ""}`),
      places: anchors.map((a) => `${a.path}:${a.startLine}${a.endLine !== a.startLine ? `-${a.endLine}` : ""}`),
    };
  });
}
