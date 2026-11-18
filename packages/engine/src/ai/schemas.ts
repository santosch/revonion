import { z } from "zod";

// What each pass answers with. One zod schema per answer gives both the JSON Schema the model has
// to match and the parser for its answer. Every field is required (empty strings and lists where
// there's nothing to say), so the shape never leaves the model guessing.

export const RawAnchorSchema = z.object({
  path: z.string().describe("Repository-relative path, e.g. src/orders/invoice.ts"),
  side: z.enum(["old", "new"]).describe('"new" for the code after the change (usual), "old" for code before it'),
  startLine: z.number().int().min(1),
  endLine: z.number().int().min(1),
});

const OptionSchema = z.object({
  label: z.string().describe("A concrete answer, e.g. 'Add an idempotency key'"),
  description: z.string().describe("What choosing this means, only when the label can't say it; else an empty string"),
  outcome: z
    .enum(["fine", "change"])
    .describe('"fine": nothing to tell the author; "change": asks the author for something (becomes a review comment)'),
  stopsReview: z.boolean().describe("Choosing it means the deeper layers aren't worth reviewing yet"),
  combines: z
    .array(z.string())
    .describe(
      "When this option means several of the other options together: their labels, exactly as written; else []"
    ),
});

const QuestionFields = {
  title: z.string().describe("Short label for lists, a few words"),
  context: z
    .string()
    .describe(
      "Markdown. What the code does in 1-2 sentences (its code is shown below it), then both sides of the trade-off"
    ),
  question: z.string().describe("The actual question to the reviewer"),
  options: z.array(OptionSchema).min(2),
  anchors: z.array(RawAnchorSchema).describe("The code the question is about"),
  priority: z.number().int().min(0).max(100).describe("How much it matters; higher is asked earlier"),
};

const DiagramNodeSchema = z.object({
  id: z.string().describe("Short id, unique in the diagram"),
  label: z.string(),
  groupKey: z.string().describe("The key of the group this node stands for, or an empty string"),
  shape: z.enum(["box", "store", "actor", "external"]),
  change: z.enum(["added", "modified", "unchanged"]),
});

const DiagramSchema = z.object({
  kind: z.enum(["flow", "sequence"]),
  title: z.string(),
  caption: z.string(),
  direction: z.enum(["LR", "TB"]).describe("Flow diagrams only"),
  nodes: z.array(DiagramNodeSchema).describe("Boxes (flow) or participants (sequence)"),
  links: z
    .array(
      z.object({
        from: z.string(),
        to: z.string(),
        label: z.string(),
        style: z.enum(["call", "return", "async"]).describe("Sequence diagrams only"),
        change: z.enum(["added", "removed", "unchanged"]),
      })
    )
    .describe("Edges (flow) or messages in order (sequence)"),
});

const OUTLINE_KINDS = [
  "module",
  "class",
  "interface",
  "type",
  "function",
  "method",
  "component",
  "route",
  "table",
  "config",
  "other",
] as const;

/** One entry of a group's structure: a module, class, function, route, table… anchored at its declaration. */
export const OutlineEntrySchema = z.object({
  kind: z.enum(OUTLINE_KINDS),
  name: z.string(),
  signature: z.string().describe("e.g. 'enqueue(job: Job): Promise<Result>', or an empty string"),
  change: z.enum(["added", "modified", "removed"]),
  anchor: RawAnchorSchema,
});

/** How much a group needs the reviewer, as the model judges it (proven harmless is the tooling's). */
export const TRIAGE_LEVELS = ["needs-you", "routine", "trivial"] as const;

export const MapOutputSchema = z.object({
  groups: z.array(
    z.object({
      key: z.string().describe("Short kebab-case id, unique, e.g. invoice-job"),
      title: z.string().describe("What the slice does, e.g. 'Background job renders invoice PDFs'"),
      summary: z.string().describe("Markdown, 1-2 sentences: what it changes and why"),
      hunkIds: z.array(z.string()),
      paths: z.array(z.string()).describe("Listed files without hunks that belong here"),
      triage: z.enum(TRIAGE_LEVELS).describe("The first guess; it sets how deep the group is investigated"),
      triageReason: z.string().describe("needs-you: why, in about 15 words; routine and trivial: a few words"),
      dependsOn: z.array(z.string()).describe("Keys of groups this one builds on"),
      outline: z
        .array(OutlineEntrySchema)
        .default([])
        .describe(
          "Routine and trivial groups: the structure the group adds or changes, one entry each, anchored at its declaration; [] for needs-you groups"
        ),
      section: z
        .string()
        .describe(
          "With 6 or more groups: a section title of a few words, shared by a run of at least two consecutive groups; else an empty string"
        ),
    })
  ),
  bigPicture: z.object({
    explanation: z
      .string()
      .describe("Markdown: what this PR is about, for someone who hasn't seen it; the description is shown too"),
    mismatches: z
      .array(
        z.object({
          kind: z
            .enum(["unstated", "missing", "different"])
            .describe(
              '"unstated": the code does it, the description doesn\'t say; "missing": the description promises it, the code doesn\'t do it; "different": done otherwise than described'
            ),
          text: z.string().describe("One sentence"),
          groupKeys: z.array(z.string()).describe("Keys of the groups it is about"),
        })
      )
      .describe("Where the description and the code don't match; [] when they match"),
  }),
  diagrams: z.array(DiagramSchema),
  scopeQuestions: z.array(z.object(QuestionFields)),
});
export type MapOutput = z.infer<typeof MapOutputSchema>;

const RISK_CATEGORIES = [
  "security",
  "auth",
  "money",
  "data-loss",
  "migration",
  "concurrency",
  "performance",
  "ci",
  "external-api",
  "other",
] as const;

/** Something a reviewer should see at its lines, written as the comment to the author. */
const WarningSchema = z.object({
  text: z
    .string()
    .describe("A review comment to the author, ready to send: what is wrong and what to do, 1-2 sentences"),
  anchor: RawAnchorSchema.describe("The lines it is about"),
});

const QUESTION_KINDS = ["risk", "pattern", "atypical", "evidence"] as const;
type QuestionKind = (typeof QUESTION_KINDS)[number];

/** A question about code, of the kinds `kinds` (each pass asks about its own point). */
const codeQuestion = <K extends QuestionKind>(kinds: readonly [K, ...K[]]) =>
  z.object({
    kind: z.enum(kinds),
    layer: z
      .enum(["architecture", "details"])
      .describe('"architecture": structure, patterns, dependencies; "details": the code itself'),
    category: z.enum(RISK_CATEGORIES).describe("Risk questions; for the others 'other'"),
    ...QuestionFields,
    related: z
      .array(RawAnchorSchema)
      .describe("pattern: existing code doing the same thing; atypical: how the repository usually does it; else []"),
    evidenceIds: z.array(z.string()).describe("evidence: the checks the question is about; else []"),
  });

export const InvestigateOutputSchema = z.object({
  triage: z.enum(TRIAGE_LEVELS),
  triageReason: z.string(),
  outline: z.array(OutlineEntrySchema),
  questions: z.array(codeQuestion(["risk"])),
  warnings: z
    .array(WarningSchema)
    .describe("Risks and bugs a reviewer should see next to the code; no decision needed"),
});
export type InvestigateOutput = z.infer<typeof InvestigateOutputSchema>;

const groupKey = z.string().describe("The key of the group it is about; an empty string for the PR as a whole");

/** What a pass across the whole PR asks: questions of its kinds and warnings, each with its group. */
const acrossOutput = <K extends QuestionKind>(kinds: readonly [K, ...K[]]) =>
  z.object({
    questions: z.array(codeQuestion(kinds).extend({ groupKey })),
    warnings: z
      .array(WarningSchema.extend({ groupKey }))
      .describe("What a reviewer should see next to the code but needn't decide; [] when none"),
  });

export const PatternsOutputSchema = acrossOutput(["pattern", "atypical"]);
export const EvidenceOutputSchema = acrossOutput(["evidence"]);
export type AcrossOutput = z.infer<typeof PatternsOutputSchema> | z.infer<typeof EvidenceOutputSchema>;

export const EditOutputSchema = z.object({
  choices: z
    .array(
      z.object({
        name: z.string().describe("The underlying choice in a few words, e.g. 'Where comments outside the diff go'"),
        candidates: z.array(z.string()).describe("The ids of the candidates about this choice"),
        settledBy: z
          .string()
          .describe("The name of another choice whose answer settles or changes this one, or an empty string"),
        needsHuman: z
          .boolean()
          .describe("Would an experienced reviewer stop and ask a human about this? false for small things"),
      })
    )
    .describe("First: the distinct choices behind the candidates, before any decision is written"),
  questions: z
    .array(
      z.object({
        from: z
          .array(z.string())
          .min(1)
          .describe("The candidate ids of the choice (and the choices it settles) this decision is made of"),
        kind: z
          .enum(["scope", "risk", "pattern", "atypical", "evidence"])
          .describe(
            "What the decision asks about, one of its candidates' kinds: 'scope' whether to build it, 'risk' what could go wrong, 'pattern' whether others should copy this way, 'atypical' a departure from the usual way, 'evidence' whether the proof is enough"
          ),
        layer: z
          .enum(["big-picture", "architecture", "details"])
          .describe("The outermost layer where a reviewer can make this decision"),
        title: z.string(),
        context: z
          .string()
          .describe("Markdown: the facts, including the specific consequences of each merged candidate"),
        question: z.string(),
        options: z.array(OptionSchema).min(2),
        priority: z.number().int().min(0).max(100),
      })
    )
    .describe(
      "One decision per choice that needs a human and isn't settled by another, most important first; each candidate in at most one"
    ),
  warnings: z
    .array(
      z.object({
        from: z
          .array(z.string())
          .min(1)
          .describe(
            "The ids of the candidate warnings (and of candidate questions too small for a decision) it is made of"
          ),
        text: z
          .string()
          .describe("A review comment to the author, ready to send: what is wrong and what to do, 1-2 sentences"),
      })
    )
    .describe("Warnings next to the code: merged, only what matters, at most five per group"),
  mismatches: z.array(z.string()).describe("The ids of the mismatches no decision covers, e.g. m1"),
  architectureExplanation: z
    .string()
    .describe(
      "Markdown: only what spans groups (new packages or modules, patterns, how the parts connect), never what a group summary says; an empty string when the groups say it all"
    ),
});
export type EditOutput = z.infer<typeof EditOutputSchema>;

export const VERDICTS = [
  "addressed",
  "partially-addressed",
  "not-addressed",
  "addressed-differently",
  "unclear",
] as const;

export const FeedbackOutputSchema = z.object({
  checks: z.array(
    z.object({
      thread: z.string().describe("The conversation's id, as given"),
      verdict: z
        .enum(VERDICTS)
        .describe(
          '"addressed": the code now does what was asked; "partially-addressed": some of it; "not-addressed": nothing changed for it; "addressed-differently": the concern is solved another way; "unclear": the code does not tell'
        ),
      title: z.string().describe("Short label for lists, a few words"),
      explanation: z.string().describe("Markdown: what changed for it and why that is the verdict"),
      askAgain: z
        .string()
        .describe(
          "Unless addressed: what to ask the author for now, as an answer that makes sense on its own (e.g. 'Validate id with orderParams, as asked'); else an empty string"
        ),
      anchors: z
        .array(RawAnchorSchema)
        .describe("Where the code it was about is now: new side, line numbers of the code now; [] if it's gone"),
    })
  ),
});
export type FeedbackOutput = z.infer<typeof FeedbackOutputSchema>;

export const PolishOutputSchema = z.object({
  texts: z.array(z.object({ id: z.string(), text: z.string().describe("The rewritten text") })),
});
export type PolishOutput = z.infer<typeof PolishOutputSchema>;

/** The JSON Schema a pass's answer must match. */
export const jsonSchema = (schema: z.ZodType) =>
  z.toJSONSchema(schema, { target: "draft-7", io: "output" }) as Record<string, unknown>;
export type RawOutlineEntry = z.infer<typeof OutlineEntrySchema>;
