import { createHash } from "node:crypto";
import type {
  Evidence,
  FeedbackCheck,
  FileChange,
  Group,
  HarmlessProof,
  ModelRun,
  OmittedFile,
  PullRequest,
  Question,
  ReviewAnswers,
  ReviewBundle,
  ReviewBundleInput,
  Visual,
  Warning,
  WritingStyle,
} from "@revonion/schema";
import type { DependencyChange } from "./dependencies.ts";
import type { ReviewThread } from "./github.ts";

/** Everything known about a PR before any judgment: the facts an analyzer works from. */
export interface AnalysisInput {
  pr: PullRequest;
  files: FileChange[];
  omitted: OmittedFile[];
  /** Files proven harmless, by path. */
  proofs: ReadonlyMap<string, HarmlessProof>;
  dependencyChanges: DependencyChange[];
  evidence: Evidence[];
  screenshots: Extract<Visual, { kind: "screenshot" }>[];
  /** The checked-out repository, for analyzers that look beyond the diff. */
  root: string;
  /** The previous round's bundle, if there is one. */
  previous?: ReviewBundle;
  /** Decisions the reviewer answered in earlier rounds (the latest answer to each). */
  decided?: EarlierDecision[];
  /** Warnings of the previous round the reviewer dismissed or turned into a comment, by id. */
  handledWarnings?: string[];
  /** The PR's conversations on lines of its code, for checking whether feedback was addressed. */
  threads?: ReviewThread[];
  /** Tells the user what's happening, for long analyses. */
  progress?: (message: string) => void;
}

/** A decision the reviewer answered in an earlier round. */
export interface EarlierDecision {
  questionId: string;
  title: string;
  question: string;
  optionId?: string;
  /** The chosen option and the reviewer's words. */
  answer: string;
}

/** The latest answer to each decision of a PR's rounds. */
export function decisionsOf(rounds: { bundle: ReviewBundle; answers: ReviewAnswers | null }[]): EarlierDecision[] {
  const decided = new Map<string, EarlierDecision>();
  for (const { bundle, answers } of rounds) {
    for (const q of bundle.questions) {
      const a = answers?.answers.find((x) => x.questionId === q.id);
      if (!a || (!a.optionId && !a.comment?.trim())) continue;
      const option = q.options.find((o) => o.id === a.optionId);
      decided.set(q.id, {
        questionId: q.id,
        title: q.title,
        question: q.question,
        ...(a.optionId ? { optionId: a.optionId } : {}),
        answer: [option?.label, a.comment?.trim()].filter(Boolean).join(". "),
      });
    }
  }
  return [...decided.values()];
}

/** The judgment part of a bundle: groups, explanations, questions. */
export interface Analysis {
  model?: string;
  /** How the texts are written. */
  style?: WritingStyle;
  /** How the analysis reached the model, e.g. "claude-code". */
  runtime?: string;
  /** Every model call, with its cost. */
  runs?: ModelRun[];
  /** What didn't go as planned, for the user (e.g. a group that couldn't be investigated). */
  warnings?: string[];
  groups: ReviewBundleInput["groups"];
  layers: ReviewBundleInput["layers"];
  questions: Question[];
  /** Warnings next to the code (the bundle's `warnings`). */
  codeWarnings?: Warning[];
  feedbackChecks: FeedbackCheck[];
}

/**
 * Turns facts into a review. The AI analyzer explains, groups and asks; the basic analyzer only
 * sorts and never judges.
 */
export interface Analyzer {
  name: string;
  /** Reads the checked-out files (not just the diff), so the checkout must be exactly the PR's head. */
  readsCheckout?: boolean;
  analyze(input: AnalysisInput): Promise<Analysis>;
}

export function contentHash(files: FileChange[], hunkIds: ReadonlySet<string>): string {
  const hash = createHash("sha256");
  for (const file of files) {
    for (const hunk of file.hunks) {
      if (hunkIds.has(hunk.id)) hash.update(`${file.path}\0${hunk.patch}\0`);
    }
  }
  return `sha256:${hash.digest("hex")}`;
}

const PROOF_TITLES: Record<HarmlessProof, string> = {
  "rename-only": "Moved files without changes",
  "formatting-only": "Formatting only",
  "lockfile-only": "Lockfiles",
  "generated-only": "Generated files",
  "docs-only": "Documentation",
  "deletion-of-unused": "Removed unused code",
};

const PROOF_REASONS: Record<HarmlessProof, string> = {
  "rename-only":
    "Moved with 100% similarity: the content is unchanged. Check that the new location doesn't change what a file does (routes or imports by convention).",
  "formatting-only": "Only the amount of whitespace changed, in languages where it carries no meaning.",
  "lockfile-only": "Only lockfiles. The dependency changes behind them are listed in the architecture layer.",
  "generated-only": "Only generated files, by their path.",
  "docs-only": "Only documentation files, by their path.",
  "deletion-of-unused": "The removed code had no remaining references.",
};

const TEST_SEGMENT = /^(test|tests|__tests__|__mocks__|spec|specs|e2e)$/;

/**
 * Where a file belongs: its first two directories, with test directories left out so tests land
 * next to their code. A file that lives only under a test directory (test/retry.ts) keeps it.
 */
export function areaOf(path: string): string {
  const dirs = path.split("/").slice(0, -1);
  const withoutTests = dirs.filter((segment) => !TEST_SEGMENT.test(segment));
  const area = withoutTests.length > 0 ? withoutTests : dirs;
  return area.length === 0 ? "(root)" : area.slice(0, 2).join("/");
}

export const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "root";

/** A group of whole files. */
export function groupOf(
  id: string,
  title: string,
  files: FileChange[],
  triage: Group["triage"],
  summary: string,
  order: number
): Group {
  const hunkIds = files.flatMap((f) => f.hunks.map((h) => h.id));
  return {
    id,
    title,
    summary,
    order,
    triage,
    hunkIds,
    paths: files.filter((f) => f.hunks.length === 0).map((f) => f.path),
    outline: [],
    dependsOn: [],
    contentHash: contentHash(files, new Set(hunkIds)),
  };
}

/** One group per kind of proof, for the files the engine proved harmless; numbered from `order`. */
export function provenGroups(input: AnalysisInput, order: number): Group[] {
  const proven = new Map<HarmlessProof, FileChange[]>();
  for (const file of input.files) {
    const proof = input.proofs.get(file.path);
    if (proof) proven.set(proof, [...(proven.get(proof) ?? []), file]);
  }
  return [...proven].map(([proof, files], i) =>
    groupOf(
      `g-proof-${proof}`,
      PROOF_TITLES[proof],
      files,
      { level: "verified-harmless", proof, reason: PROOF_REASONS[proof] },
      `${files.length} file(s).`,
      order + i
    )
  );
}

/**
 * Sorts a PR without judging it: proven-harmless files by proof, everything else by area. No
 * explanations, no questions. Useful without an AI provider, and as the analyzer's fallback.
 */
export const basicAnalyzer: Analyzer = {
  name: "basic",
  async analyze(input) {
    const areas = new Map<string, FileChange[]>();
    for (const file of input.files) {
      if (input.proofs.has(file.path)) continue;
      const area = areaOf(file.path);
      areas.set(area, [...(areas.get(area) ?? []), file]);
    }
    const size = (files: FileChange[]) => files.reduce((n, f) => n + f.additions + f.deletions, 0);
    const groups: Group[] = [...areas]
      .toSorted(([, a], [, b]) => size(b) - size(a))
      .map(([area, files], order) =>
        groupOf(
          `g-${slug(area)}`,
          area,
          files,
          { level: "needs-you", reason: "Not analysed: nothing here was judged." },
          `${files.length} changed file(s) in \`${area}\`.`,
          order
        )
      );
    groups.push(...provenGroups(input, groups.length));

    const notice =
      "This review was generated **without AI analysis**: changes are sorted by directory, and only what git can prove harmless is marked as such. There are no explanations or questions yet.";
    return {
      groups,
      layers: {
        bigPicture: {
          explanation: notice,
          statedIntent: input.pr.body.trim() || "_The PR has no description._",
          delivered: groups.map((g) => `- **${g.title}**: ${g.summary}`).join("\n") || "_No changes._",
          scopeNotes: [],
          visuals: input.screenshots,
        },
        architecture: { explanation: notice, dependencyChanges: input.dependencyChanges },
        details: { explanation: notice, blindSpots: [] },
      },
      questions: [],
      feedbackChecks: [],
    };
  },
};
