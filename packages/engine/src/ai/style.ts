import type { WritingStyle } from "@onion-review/schema";

// How the review's texts are written. The whole point of the review is to make a large PR easy to
// take in, so its own texts have to be easy to read. Each style has rules for the model, and the
// limits a check holds every text to; texts that break them are rewritten in one more pass.

interface StyleRules {
  /** The rules, as the system prompts state them. */
  prompt: string;
  /** The longest sentence allowed, in words; null when not checked. */
  maxWords: number | null;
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
  ste: { prompt: STE, maxWords: 25 },
  detailed: { prompt: DETAILED, maxWords: null },
  caveman: { prompt: CAVEMAN, maxWords: 12 },
};

export const DEFAULT_STYLE: WritingStyle = "ste";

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

/** What in `text` breaks the style's limits, for the rewrite pass; empty when nothing does. */
export function styleProblems(text: string, style: WritingStyle): string[] {
  const { maxWords } = STYLES[style];
  if (maxWords === null) return [];
  const problems = sentences(text)
    .filter((s) => words(s) > maxWords)
    .map((s) => `${words(s)} words (at most ${maxWords}): "${s}"`);
  const plain = prose(text);
  const padding = new Set([...plain.matchAll(PADDING_PATTERN)].map((m) => m[1]!.toLowerCase().replace("’", "'")));
  for (const phrase of padding) problems.push(`padding: "${phrase}"`);
  if (/\w — \w|\w – \w|;\s/.test(plain)) problems.push("a dash or semicolon joins clauses");
  return problems;
}
