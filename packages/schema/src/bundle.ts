import { z } from "zod";
import {
  Anchor,
  CodeSnippet,
  Id,
  ImageUrl,
  LayerId,
  Markdown,
  PrRef,
  SCHEMA_VERSION,
  WebUrl,
  WritingStyle,
} from "./common.ts";

// ─── Pull request ────────────────────────────────────────────────────────────

export const PullRequest = PrRef.extend({
  url: WebUrl,
  title: z.string(),
  body: Markdown,
  author: z.string(),
  isDraft: z.boolean(),
  baseRef: z.string(),
  headRef: z.string(),
  /** The tip of the base branch. */
  baseSha: z.string().min(7),
  headSha: z.string().min(7),
  /**
   * Where the branch left its base: the diff starts here, like GitHub's, so old line numbers refer
   * to this commit (not to baseSha, which may have moved on).
   */
  mergeBaseSha: z.string().min(7).optional(),
  labels: z.array(z.string()).default([]),
  linkedIssues: z.array(z.object({ number: z.number().int().positive(), title: z.string(), url: WebUrl })).default([]),
});
export type PullRequest = z.infer<typeof PullRequest>;

// ─── Code ────────────────────────────────────────────────────────────────────

export const HunkRole = z.enum(["code", "test", "translation", "config", "docs", "generated", "lockfile"]);
export type HunkRole = z.infer<typeof HunkRole>;

export const Hunk = z.object({
  id: Id,
  oldStart: z.number().int().nonnegative(),
  oldLines: z.number().int().nonnegative(),
  newStart: z.number().int().nonnegative(),
  newLines: z.number().int().nonnegative(),
  /** The hunk body in unified diff format (lines prefixed with " ", "+" or "-"). */
  patch: z.string(),
  role: HunkRole.default("code"),
});
export type Hunk = z.infer<typeof Hunk>;

export const FileChange = z.object({
  path: z.string().min(1),
  previousPath: z.string().optional(),
  status: z.enum(["added", "modified", "deleted", "renamed", "copied"]),
  language: z.string().optional(),
  binary: z.boolean().default(false),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  hunks: z.array(Hunk),
  /**
   * The whole file before and after the change, so hunks can be highlighted in context (a hunk
   * may start inside a comment or string). Left out for large files.
   */
  baseContent: z.string().optional(),
  headContent: z.string().optional(),
});
export type FileChange = z.infer<typeof FileChange>;

/** Files the engine could not analyse. Listed so nothing disappears silently. */
export const OmittedFile = z.object({
  path: z.string().min(1),
  reason: z.enum(["binary", "too-large", "excluded-by-config", "unsupported"]),
  detail: z.string().optional(),
});
export type OmittedFile = z.infer<typeof OmittedFile>;

// ─── Groups ──────────────────────────────────────────────────────────────────

/** Deterministic proofs that a group is harmless. Never decided by an LLM alone. */
export const HarmlessProof = z.enum([
  "rename-only",
  "formatting-only",
  "lockfile-only",
  "generated-only",
  "docs-only",
  "deletion-of-unused",
]);
export type HarmlessProof = z.infer<typeof HarmlessProof>;

export const Triage = z.discriminatedUnion("level", [
  z.object({
    level: z.literal("verified-harmless"),
    proof: HarmlessProof,
    reason: z.string(),
  }),
  z.object({
    level: z.literal("routine"),
    reason: z.string(),
  }),
  /**
   * Routine that can't change what the program does (texts, translations, comments, docs, renames
   * with every use updated, type-only changes): the quiet end of routine, walked the same way.
   */
  z.object({
    level: z.literal("trivial"),
    reason: z.string(),
  }),
  z.object({
    level: z.literal("needs-you"),
    reason: z.string(),
  }),
]);
export type Triage = z.infer<typeof Triage>;

/** One entry of a group's layer-2 outline: the shape of the code, bodies collapsed. */
export const OutlineEntry = z.object({
  kind: z.enum([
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
  ]),
  name: z.string(),
  /** e.g. "enqueue(job: Job): Promise<Result>" */
  signature: z.string().optional(),
  change: z.enum(["added", "modified", "removed"]),
  anchor: Anchor,
});
export type OutlineEntry = z.infer<typeof OutlineEntry>;

export const Group = z.object({
  id: Id,
  title: z.string(),
  /** What this slice of the change does and why, in plain words. */
  summary: Markdown,
  /** Position in the suggested reading order (0 = first). */
  order: z.number().int().nonnegative(),
  triage: Triage,
  /** Every hunk belongs to exactly one group. */
  hunkIds: z.array(Id),
  /** Files in this group that have no hunks: pure renames, binary or too-large files. */
  paths: z.array(z.string()).default([]),
  outline: z.array(OutlineEntry).default([]),
  /** Groups this one builds on; used for ordering and diagram edges. */
  dependsOn: z.array(Id).default([]),
  /** Hash of the group's hunks + analysed context; the cache key across rounds. */
  contentHash: z.string(),
  /** Relation to the previous round; absent in round 1. */
  sinceLastRound: z.enum(["new", "changed", "unchanged"]).optional(),
  /**
   * The section the group belongs to, a few words; only in PRs with many groups. A section is a
   * run of consecutive groups.
   */
  section: z.string().optional(),
});
export type Group = z.infer<typeof Group>;

// ─── Layer 1 visuals ─────────────────────────────────────────────────────────

// Diagrams are structured data that the UI draws itself: nodes link to groups, colours follow the
// theme, and the viewer stays small.

/** A box in a flow diagram or a participant in a sequence diagram. */
export const DiagramNode = z.object({
  id: Id,
  label: z.string(),
  /** Clicking the node opens this group. */
  groupId: Id.optional(),
  shape: z.enum(["box", "store", "actor", "external"]).default("box"),
  /** Whether this node is new, changed or untouched by the PR. */
  change: z.enum(["added", "modified", "unchanged"]).default("unchanged"),
});
export type DiagramNode = z.infer<typeof DiagramNode>;

export const Visual = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("screenshot"),
    id: Id,
    url: ImageUrl,
    /** Where the image is on the web, when `url` embeds it. */
    source: WebUrl.optional(),
    alt: z.string().default(""),
    caption: z.string().optional(),
  }),
  z.object({
    kind: z.literal("flow-diagram"),
    id: Id,
    title: z.string(),
    caption: z.string().optional(),
    direction: z.enum(["LR", "TB"]).default("LR"),
    nodes: z.array(DiagramNode).min(1),
    edges: z
      .array(
        z.object({
          from: Id,
          to: Id,
          label: z.string().optional(),
          change: z.enum(["added", "removed", "unchanged"]).default("unchanged"),
        })
      )
      .default([]),
  }),
  z.object({
    kind: z.literal("sequence-diagram"),
    id: Id,
    title: z.string(),
    caption: z.string().optional(),
    participants: z.array(DiagramNode).min(2),
    messages: z.array(
      z.object({
        from: Id,
        to: Id,
        label: z.string(),
        style: z.enum(["call", "return", "async"]).default("call"),
        change: z.enum(["added", "removed", "unchanged"]).default("unchanged"),
      })
    ),
  }),
]);
export type Visual = z.infer<typeof Visual>;

// ─── Evidence ────────────────────────────────────────────────────────────────

export const Evidence = z.object({
  id: Id,
  kind: z.enum(["ci-check", "test-run", "screenshot", "ai-review", "manual-test", "other"]),
  title: z.string(),
  status: z.enum(["pass", "fail", "pending", "neutral"]),
  summary: Markdown.optional(),
  url: WebUrl.optional(),
  groupIds: z.array(Id).default([]),
});
export type Evidence = z.infer<typeof Evidence>;

// ─── Questions ───────────────────────────────────────────────────────────────

export const QuestionOption = z.object({
  id: Id,
  label: z.string(),
  description: z.string().optional(),
  /**
   * What choosing this option means for the review output: "fine" needs no comment at all,
   * "change" asks the author for something and becomes a review comment.
   */
  outcome: z.enum(["fine", "change"]).default("change"),
  /** Choosing this option ends the review at this layer (onion: stop and give feedback). */
  stopsReview: z.boolean().default(false),
  /** For an option that stands for several others together ("both", "all of them"): their ids. */
  combines: z.array(Id).default([]),
});
export type QuestionOption = z.infer<typeof QuestionOption>;

const QuestionBase = z.object({
  /** Stable across rounds while the anchored code is unchanged. */
  id: Id,
  layer: LayerId,
  groupId: Id.optional(),
  /** Short label for lists, e.g. "Retry without idempotency key". */
  title: z.string(),
  /** Neutral explanation of the facts. Must not lead towards an answer. */
  context: Markdown,
  /** The actual question. */
  question: z.string(),
  options: z.array(QuestionOption).min(1),
  anchors: z.array(Anchor).default([]),
  /** Higher = asked earlier. */
  priority: z.number().int().min(0).max(100),
  /** The previous round's answer, when the question returns because its code changed. */
  previousAnswer: z
    .object({ round: z.number().int().positive(), optionId: Id.optional(), comment: z.string().optional() })
    .optional(),
});

export const Question = z.discriminatedUnion("kind", [
  QuestionBase.extend({ kind: z.literal("scope") }),
  QuestionBase.extend({
    kind: z.literal("risk"),
    category: z.enum([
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
    ]),
  }),
  QuestionBase.extend({
    kind: z.literal("pattern"),
    /** Existing code showing the established way, if there is one. */
    existing: z.array(CodeSnippet).default([]),
  }),
  QuestionBase.extend({
    kind: z.literal("atypical"),
    /** How the repo usually does it. */
    typical: z.array(CodeSnippet).min(1),
  }),
  QuestionBase.extend({
    kind: z.literal("evidence"),
    evidenceIds: z.array(Id).default([]),
  }),
  QuestionBase.extend({
    kind: z.literal("feedback"),
    feedbackCheckId: Id,
  }),
]);
export type Question = z.infer<typeof Question>;
export type QuestionKind = Question["kind"];

// ─── Feedback checks (round ≥ 2) ─────────────────────────────────────────────

export const FeedbackCheck = z.object({
  id: Id,
  thread: z.object({
    url: WebUrl,
    author: z.string(),
    body: Markdown,
    createdAt: z.iso.datetime(),
    /** Code the comment was about, as it was then. */
    before: CodeSnippet.optional(),
  }),
  verdict: z.enum(["addressed", "partially-addressed", "not-addressed", "addressed-differently", "unclear"]),
  explanation: Markdown,
  /** Where the code it was about is now. */
  anchors: z.array(Anchor).default([]),
});
export type FeedbackCheck = z.infer<typeof FeedbackCheck>;

// ─── Layers ──────────────────────────────────────────────────────────────────

/**
 * Where the PR's description and its code don't match: something the code does that the
 * description doesn't say, something the description promises that the code doesn't do, or
 * something done differently than described.
 */
export const Mismatch = z.object({
  kind: z.enum(["unstated", "missing", "different"]),
  text: Markdown,
  /** The groups it is about. */
  groupIds: z.array(Id).default([]),
});
export type Mismatch = z.infer<typeof Mismatch>;

export const BigPictureLayer = z.object({
  /** What the PR is about, for someone who hasn't seen it; the description itself is shown too. */
  explanation: Markdown,
  /** Empty when the description and the code match. */
  mismatches: z.array(Mismatch).default([]),
  visuals: z.array(Visual).default([]),
});

export const ArchitectureLayer = z.object({
  /** Only what spans groups; empty when the groups say it all. */
  explanation: Markdown.default(""),
  dependencyChanges: z
    .array(
      z.object({
        name: z.string(),
        ecosystem: z.string(),
        change: z.enum(["added", "removed", "upgraded", "downgraded"]),
        from: z.string().optional(),
        to: z.string().optional(),
        license: z.string().optional(),
      })
    )
    .default([]),
});

/**
 * Something a reviewer should see next to the code, but needn't decide: a risk, a small bug, or
 * what tests and checks won't catch. The reviewer can dismiss it, or turn it into a comment.
 */
export const Warning = z.object({
  id: Id,
  groupId: Id,
  /** The lines it is about. */
  anchor: Anchor,
  /** Written as a review comment to the author, so the reviewer reads what would be sent. */
  text: Markdown,
});
export type Warning = z.infer<typeof Warning>;

// ─── Bundle ──────────────────────────────────────────────────────────────────

/** One call to a model while generating: what it was for and what it cost. */
export const ModelRun = z.object({
  /** The analysis pass, e.g. "map", "investigate", "edit". */
  pass: z.string(),
  /** What the run was about, e.g. the group it investigated. */
  label: z.string().optional(),
  model: z.string(),
  /** As the runtime reports it: an estimate from list prices, not a bill. */
  costUsd: z.number().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  cacheReadTokens: z.number().int().nonnegative().default(0),
  cacheWriteTokens: z.number().int().nonnegative().default(0),
  durationMs: z.number().nonnegative(),
  turns: z.number().int().nonnegative().optional(),
});
export type ModelRun = z.infer<typeof ModelRun>;

/** How many places of a usage are listed; the count covers all of them. */
export const USAGE_PLACES = 20;

/**
 * Something the PR declares (a function, a class, an exported constant), and where its name is
 * found across the repository at the PR's head, its declaration aside. By name (a mention in a
 * comment or a string counts too), or, with `exact`, the references a language server found.
 */
export const Usage = z.object({
  name: z.string().min(1),
  kind: z.enum(["function", "class", "constant"]),
  /** The declaration, on the new side. */
  path: z.string().min(1),
  line: z.number().int().positive(),
  /** Lines the name is found on, besides the declaration. */
  count: z.number().int().nonnegative(),
  /** The files they are in. */
  files: z.number().int().nonnegative(),
  /** The first of them. */
  places: z.array(z.object({ path: z.string().min(1), line: z.number().int().positive() })).max(USAGE_PLACES),
  /** The places are references a language server found, not lines that name it. */
  exact: z.boolean().optional(),
});
export type Usage = z.infer<typeof Usage>;

const lineNo = z.number().int().positive();
const column = z.number().int().nonnegative();
/** An index into one of `CodeFacts`' lists, or -1 for none. */
const ref = z.number().int().min(-1);

/**
 * What language servers know about the code the diff shows (new side): what a name is (its type
 * and documentation, shown on hover), where it is declared (Ctrl/Cmd-click), and the types left
 * to inference (shown inline if wanted). Only what the servers knew: names whose type they couldn't
 * tell aren't here. Columns count UTF-16 code units, as JavaScript strings do.
 */
export const CodeFacts = z.object({
  /** The servers that answered, e.g. "tsrs 0.21.0". */
  servers: z.array(z.string()),
  /** What a name is, as Markdown (a code block with its signature, then its documentation); each once. */
  hovers: z.array(z.string()),
  /** Where names are declared, in the repository. */
  definitions: z.array(z.object({ path: z.string().min(1), line: lineNo, column })),
  /** Files that declarations are in but the bundle has no content of: their content, to show them. */
  sources: z.array(z.object({ path: z.string().min(1), content: z.string() })).default([]),
  files: z.array(
    z.object({
      path: z.string().min(1),
      /** Names on the file's new lines: line, column, length, hover (index), definition (index). */
      names: z.array(z.tuple([lineNo, column, z.number().int().positive(), ref, ref])),
      /** Types left to inference: line, column they follow, the text (e.g. ": string"). */
      inlays: z.array(z.tuple([lineNo, column, z.string()])).default([]),
    })
  ),
});
export type CodeFacts = z.infer<typeof CodeFacts>;

export const ReviewBundle = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  generatedAt: z.iso.datetime(),
  generator: z.object({
    name: z.string(),
    version: z.string(),
    model: z.string().optional(),
    /** How the analysis reached the model, e.g. "claude-code". */
    runtime: z.string().optional(),
    /** How the texts were written. */
    style: WritingStyle.optional(),
    /** Every model call of this round, with its cost. */
    runs: z.array(ModelRun).default([]),
  }),
  pr: PullRequest,
  round: z.object({
    number: z.number().int().positive(),
    previous: z.object({ number: z.number().int().positive(), headSha: z.string() }).optional(),
  }),
  files: z.array(FileChange),
  omitted: z.array(OmittedFile).default([]),
  groups: z.array(Group),
  layers: z.object({
    bigPicture: BigPictureLayer,
    architecture: ArchitectureLayer,
  }),
  questions: z.array(Question),
  warnings: z.array(Warning).default([]),
  evidence: z.array(Evidence).default([]),
  feedbackChecks: z.array(FeedbackCheck).default([]),
  /** What the PR declares and where it is used; empty when it wasn't looked up. */
  usages: z.array(Usage).default([]),
  /** Types, documentation and declarations from language servers; absent when none could be asked. */
  codeFacts: CodeFacts.optional(),
});
export type ReviewBundle = z.infer<typeof ReviewBundle>;
export type ReviewBundleInput = z.input<typeof ReviewBundle>;

/**
 * Whether a file holds translations, by its path: a translations module (`translations.ts`), a
 * file in an i18n or locales folder, or a translation format (.po, .xlf, .arb, .strings).
 */
export function isTranslationPath(path: string): boolean {
  return (
    /(^|\/)translations?\.[cm]?[jt]sx?$/i.test(path) ||
    /(^|\/)(i18n|l10n|locales?|translations)\//i.test(path) ||
    /\.(po|pot|xlf|xliff|arb|strings|stringsdict)$/i.test(path)
  );
}
