import type { Runtime } from "@revonion/engine";
import type { ModelRun } from "@revonion/schema";
import { z } from "zod";
import type { Finding } from "./findings.ts";

// Which findings of different runs are the same issue, and which runs found what a human reviewer
// raised. A model judges it: the same issue is worded differently from run to run, framed as a
// decision in one and a warning in another, or anchored a few lines apart.

export type Weight = "high" | "medium" | "low";

/** One underlying issue and the findings, from any run, that are about it. */
export interface Issue {
  name: string;
  weight: Weight;
  findings: string[];
}

/** Something a reviewer raised on this code, to see whether the runs find it too. */
export interface Expected {
  id: string;
  text: string;
  /** Who raised it, e.g. a reviewer's login. */
  source?: string;
}

export interface Matching {
  issues: Issue[];
  /** Per expected finding, the findings that cover it. */
  expected: { id: string; findings: string[] }[];
  run?: ModelRun;
}

const OutputSchema = z.object({
  issues: z.array(
    z.object({
      name: z.string().describe("The issue in a few words"),
      weight: z.enum(["high", "medium", "low"]),
      findings: z.array(z.string()).describe("Ids of the findings about it"),
    })
  ),
  expected: z.array(
    z.object({
      id: z.string().describe("The expected finding's id"),
      findings: z.array(z.string()).describe("Ids of the findings that cover it; [] when none does"),
    })
  ),
});

const SYSTEM = `You compare automated code reviews of the same pull request. Several runs reviewed the same code. Each produced findings: decisions it asks the reviewer to make, warnings next to the code, and mismatches between the PR's description and its code.

Group the findings into issues: findings are one issue when they are about the same underlying problem or choice in the code, even when worded differently, framed as a decision in one run and as a warning in another, or pointing at nearby lines. They are one issue only if acting on one settles the other; the same file or topic alone is not enough. Every finding belongs to at least one issue; an issue may have findings from one run only. A finding that raises several separate problems (e.g. a decision about the proof that names several gaps, each with its own option) belongs to each of those issues.

Give each issue a weight: "high" when a reviewer must know it before merging (a real bug, a security, data or money risk, a choice that is costly to undo later); "medium" when it is worth raising; "low" when it is minor (polish, wording, docs, unlikely edge cases).

Then, for each expected finding (an issue a reviewer raised on this code), list the findings that cover it: about the same problem, not merely the same file.`;

function promptOf(findings: Finding[], expected: Expected[]): string {
  const lines = findings.map(
    (f) =>
      `- ${f.id} (run ${f.run}, ${f.kind}${f.priority !== undefined ? `, priority ${f.priority}` : ""}${f.places.length > 0 ? `, at ${f.places.join(", ")}` : ""}): ${f.title}. ${f.text}`
  );
  return [
    "<findings>",
    ...lines,
    "</findings>",
    "",
    "<expected>",
    ...(expected.length === 0 ? ["(none)"] : expected.map((e) => `- ${e.id}: ${e.text.replace(/\s+/g, " ")}`)),
    "</expected>",
  ].join("\n");
}

/**
 * Makes the model's answer whole: unknown ids dropped, each finding once per issue (a finding may
 * raise several issues), findings it left out each an issue of their own, every expected finding
 * listed once.
 */
export function normalize(
  output: z.infer<typeof OutputSchema>,
  findings: Finding[],
  expected: Expected[]
): Omit<Matching, "run"> {
  const known = new Map(findings.map((f) => [f.id, f]));
  const placed = new Set<string>();
  const issues: Issue[] = [];
  for (const issue of output.issues) {
    const own = [...new Set(issue.findings)].filter((id) => known.has(id));
    if (own.length === 0) continue;
    for (const id of own) placed.add(id);
    issues.push({ name: issue.name.trim() || known.get(own[0]!)!.title, weight: issue.weight, findings: own });
  }
  for (const f of findings) {
    if (!placed.has(f.id)) issues.push({ name: f.title, weight: "medium", findings: [f.id] });
  }
  const covered = new Map(output.expected.map((e) => [e.id, e.findings]));
  return {
    issues,
    expected: expected.map((e) => ({
      id: e.id,
      findings: [...new Set(covered.get(e.id) ?? [])].filter((id) => known.has(id)),
    })),
  };
}

export async function matchFindings(
  findings: Finding[],
  expected: Expected[],
  options: { runtime: Runtime; model: string; cwd: string; signal?: AbortSignal }
): Promise<Matching> {
  const { output, run } = await options.runtime.run(
    {
      pass: "eval-match",
      system: SYSTEM,
      prompt: promptOf(findings, expected),
      schema: z.toJSONSchema(OutputSchema, { target: "draft-7", io: "output" }),
      explore: false,
      model: options.model,
      maxBudgetUsd: 3,
    },
    options.cwd,
    options.signal
  );
  return { ...normalize(OutputSchema.parse(output), findings, expected), run };
}
