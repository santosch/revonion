import type { WritingStyle } from "@revonion/schema";

// How the review's texts are written. The whole point of the review is to make a large PR easy to
// take in, so its own texts have to be easy to read. Each style has rules for the model, and the
// limits a check holds every text to; texts that break them are rewritten in one more pass.

interface StyleRules {
  /** The rules, as the system prompts state them. */
  prompt: string;
  /** The longest sentence allowed, in words; null when not checked. */
  maxWords: number | null;
  /** How the word budgets scale in this style. */
  budgetFactor: number;
}

/** Phrases that sound like an essay, not like a manual. Checked in "ste" and "caveman". */
const PADDING = [
  "it's worth noting",
  "it is worth noting",
  "worth a glance",
  "notably",
  "why it matters",
  "on the other side",
  "on the other hand",
  "carries the most risk",
  "rests on",
  "boils down to",
  "at the end of the day",
  "in other words",
  "arguably",
  "essentially",
  "crucially",
  "importantly",
  "in short",
];

/** Talk about the review itself, not about the code: the reviewer doesn't care how it was made. */
const PROCESS = [
  "kept group",
  "kept groups",
  "kept from the last round",
  "earlier round",
  "earlier rounds",
  "last round",
  "previous round",
  "the reason for the flag",
];

const PROCESS_PATTERN = new RegExp(`\\b(${PROCESS.join("|")})\\b`, "gi");

const PADDING_PATTERN = new RegExp(`\\b(${PADDING.map((p) => p.replace(/'/g, "['’]")).join("|")})\\b`, "gi");

const STE = `Write in Simplified Technical English: the rules of ASD-STE100, the standard for aircraft maintenance manuals, without its fixed dictionary. Every text the reviewer reads follows them:
- One idea per sentence. At most 20 words in a sentence; in an explanation, at most 25.
- Active voice: say who does what. "The workflow uploads the tarball", not "The tarball is uploaded".
- Common words, each in one meaning. Use names from the code (files, functions, flags) exactly as they are.
- At most three nouns in a row. "release bucket policy" is fine, "CLI release bucket write access policy" is not.
- Paragraphs of at most four sentences. Three or more items become a list.
- No figures of speech, no drama ("carries the most risk", "rests on"), no hedges ("arguably", "it seems"), no filler ("notably", "it's worth noting", "Why it matters:").
- No dashes or semicolons to join clauses, no asides in parentheses. Write a new sentence instead.

Bad: "The installer's sha256 check compares against a manifest from the same bucket, so it catches corruption but not tampering."
Good: "The installer checks the sha256 sum. The sum comes from the same bucket as the file. So the check finds damaged files, but not changed files."`;

const DETAILED = `Write in plain, concrete English. Explain fully: the reviewer may not know this code. Name files, functions and flags exactly as they are.`;

const CAVEMAN = `Write caveman style: as short as possible. Fragments are fine, articles are not needed. At most 12 words in a sentence. Facts only, no explanations of things a developer knows. Names from the code exactly as they are.

Example: "Publish guard: only branch check. No environment. Role made by hand, not in CDK."`;

export const STYLES: Record<WritingStyle, StyleRules> = {
  ste: { prompt: STE, maxWords: 25, budgetFactor: 1 },
  detailed: { prompt: DETAILED, maxWords: null, budgetFactor: 2 },
  caveman: { prompt: CAVEMAN, maxWords: 12, budgetFactor: 0.6 },
};

export const DEFAULT_STYLE: WritingStyle = "ste";

// Word budgets: the most words a text of each kind should have. A bigger PR has more texts, not
// longer ones: texts about one thing (a group, a decision, a warning) have fixed budgets; texts about
// the whole PR grow with it, slowly.

export type TextKind =
  | "explanation"
  | "mismatch"
  | "structure"
  | "summary"
  | "reason"
  | "context"
  | "option"
  | "warning"
  | "feedback"
  | "caption";

export type Budgets = Record<TextKind, number>;

/** Texts this far over their budget are shortened in the polish pass. */
const OVER_BUDGET = 1.5;

/**
 * The budgets for a PR: `changedLines` it changes (proven-harmless files left out), and `groups`
 * the reviewer goes through (proven-harmless ones left out).
 */
export function budgetsFor(size: { changedLines: number; groups: number }, style: WritingStyle): Budgets {
  const factor = STYLES[style].budgetFactor;
  const scaled = (words: number) => Math.round(words * factor);
  // About one sentence for a few lines, a paragraph for 100,000 lines.
  const explanation = Math.min(90, Math.max(20, 20 + 20 * Math.log10(Math.max(1, size.changedLines) / 30)));
  return {
    explanation: scaled(explanation),
    mismatch: scaled(30),
    // Nothing spans groups when there is one; then a few words per group, up to a short paragraph.
    structure: size.groups <= 1 ? 0 : scaled(Math.min(120, 12 * size.groups)),
    summary: scaled(40),
    reason: scaled(15),
    context: scaled(80),
    option: scaled(20),
    warning: scaled(40),
    feedback: scaled(50),
    caption: scaled(30),
  };
}

/** The budgets as the prompts state them. */
export function budgetNote(budgets: Budgets): string {
  return [
    "## Word budgets",
    "Upper limits, not targets: shorter is better. Code names count as one word.",
    `- big picture explanation: ${budgets.explanation} words`,
    `- each mismatch: one sentence, ${budgets.mismatch} words`,
    `- structure explanation: ${budgets.structure === 0 ? "none (leave it empty)" : `${budgets.structure} words, or empty`}`,
    `- group summary: 1-2 sentences, ${budgets.summary} words`,
    `- reason: ${budgets.reason} words for needs-you, a few words for routine`,
    `- decision context: ${budgets.context} words; option description: ${budgets.option} words`,
    `- warning: 1-2 sentences, ${budgets.warning} words`,
    `- feedback explanation: ${budgets.feedback} words`,
    `- diagram caption: ${budgets.caption} words`,
  ].join("\n");
}

/** The text as prose: code blocks, code spans, link targets, HTML entities and tables left out. */
function prose(text: string): string {
  return text
    .replace(/```[\s\S]*?(?:```|$)/g, "\n")
    .replace(/`[^`\n]*`/g, "CODE")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/&[a-z]+;|&#\d+;/gi, " ")
    .replace(/^\s*\|.*$/gm, "");
}

/** The text's sentences, without code (code spans and blocks don't count as words). */
export function sentences(text: string): string[] {
  return prose(text)
    .split(/\n|(?<=[.!?:])\s+(?=[A-Z"(*])/)
    .map((s) => s.replace(/^\s*(?:[-*+]|\d+\.|#+)\s+/, "").trim())
    .filter((s) => /[A-Za-z]/.test(s));
}

const words = (sentence: string) => sentence.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;

/**
 * What in `text` breaks the style's limits, for the rewrite pass; empty when nothing does. With a
 * `budget`, a text well over it has to be shortened, and talk about the review itself goes.
 */
export function styleProblems(text: string, style: WritingStyle, budget?: number): string[] {
  const problems: string[] = [];
  const plain = prose(text);
  if (budget !== undefined) {
    const count = words(plain);
    if (count > budget * OVER_BUDGET) {
      problems.push(`${count} words (budget ${budget}): shorten it, keep what the reviewer needs`);
    }
  }
  const process = new Set([...plain.matchAll(PROCESS_PATTERN)].map((m) => m[1]!.toLowerCase()));
  for (const phrase of process) problems.push(`talks about the review, not the code: "${phrase}"`);
  const { maxWords } = STYLES[style];
  if (maxWords === null) return problems;
  problems.push(
    ...sentences(text)
      .filter((s) => words(s) > maxWords)
      .map((s) => `${words(s)} words (at most ${maxWords}): "${s}"`)
  );
  const padding = new Set([...plain.matchAll(PADDING_PATTERN)].map((m) => m[1]!.toLowerCase().replace("’", "'")));
  for (const phrase of padding) problems.push(`padding: "${phrase}"`);
  if (/\w — \w|\w – \w|;\s/.test(plain)) problems.push("a dash or semicolon joins clauses");
  return problems;
}
