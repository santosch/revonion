import type { Group, Question, ReviewBundle } from "@revonion/schema";

// How much a reviewer reads in a review, page by page along the review's path, and how much of it
// is said twice. The PR's description isn't counted: it is the author's text, not the review's.

/** Reading speed, words per minute. */
export const WPM = 230;
/** A sentence counts as said elsewhere when this share of its words is in a sentence of another text. */
const SAID_ELSEWHERE = 0.6;

interface Page {
  name: string;
  /** The texts on the page, each with where it comes from. */
  texts: { source: string; text: string }[];
}

export interface ReadingStats {
  changedLines: number;
  pages: { name: string; words: number }[];
  words: number;
  minutes: number;
  /** Words in sentences that mostly repeat an earlier text, and in texts shown again. */
  repeated: number;
}

export const countWords = (text: string) => text.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;

const decision = (q: Question): Page["texts"] => [
  { source: `q:${q.id}:context`, text: q.context },
  { source: `q:${q.id}:question`, text: q.question },
  ...q.options.flatMap((o) => [
    { source: `q:${q.id}:label`, text: o.label },
    { source: `q:${q.id}:option`, text: o.description ?? "" },
  ]),
];

const groupHeader = (g: Group): Page["texts"] => [
  { source: `g:${g.id}:summary`, text: g.summary },
  { source: `g:${g.id}:reason`, text: g.triage.reason },
];

/** The pages of a review in the order it is walked (the app's path, see ui's model/path.ts). */
function pagesOf(b: ReviewBundle): Page[] {
  const { bigPicture, architecture } = b.layers;
  const { questions } = b;
  const of = (layer: string, groupId?: string) =>
    questions.filter((q) => q.layer === layer && (groupId === undefined ? !q.groupId : q.groupId === groupId));
  const pages: Page[] = [
    {
      name: "Big picture",
      texts: [
        { source: "explanation", text: bigPicture.explanation },
        ...bigPicture.mismatches.map((m, i) => ({ source: `mismatch:${i}`, text: m.text })),
        ...bigPicture.visuals.flatMap((v) =>
          v.kind !== "screenshot" && v.caption ? [{ source: `visual:${v.id}`, text: v.caption }] : []
        ),
      ],
    },
    ...questions.filter((q) => q.layer === "big-picture").map((q) => ({ name: `  ${q.title}`, texts: decision(q) })),
    { name: "Structure", texts: [{ source: "structure", text: architecture.explanation }] },
    ...of("architecture").map((q) => ({ name: `  ${q.title}`, texts: decision(q) })),
  ];
  for (const g of b.groups) {
    if (g.triage.level === "verified-harmless") continue;
    pages.push({ name: g.title, texts: groupHeader(g) });
    for (const q of of("architecture", g.id)) pages.push({ name: `  ${q.title}`, texts: decision(q) });
    if (g.triage.level === "needs-you") {
      const warnings = b.warnings.filter((w) => w.groupId === g.id);
      pages.push({ name: "  Code", texts: warnings.map((w) => ({ source: `w:${w.id}`, text: w.text })) });
    }
    for (const q of of("details", g.id)) pages.push({ name: `    ${q.title}`, texts: decision(q) });
  }
  pages.push(...of("details").map((q) => ({ name: q.title, texts: decision(q) })));
  return pages;
}

const STOP = new Set(
  "the a an and or of to in on for it its is are be with by from that this as at not no so each one can only also then when which into all any after before".split(
    " "
  )
);
const sentencesOf = (text: string) =>
  text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => countWords(s) > 3);

/** A sentence's distinctive words. */
export const tokens = (text: string) =>
  new Set(
    [...text.toLowerCase().matchAll(/[a-z0-9_.\-/]+/g)].map((m) => m[0]).filter((t) => t.length > 2 && !STOP.has(t))
  );

/** Words in sentences that mostly say what an earlier sentence of another text said, and texts shown again. */
function repeatedWords(pages: Page[]): number {
  // Sentences of the same decision or group (its question and its context) don't count against each other.
  const owner = (source: string) => source.split(":").slice(0, 2).join(":");
  const shown = new Set<string>();
  const seen: { owner: string; tokens: Set<string> }[] = [];
  let repeated = 0;
  for (const page of pages) {
    for (const { source, text } of page.texts) {
      if (shown.has(source)) {
        repeated += countWords(text);
        continue;
      }
      shown.add(source);
      for (const sentence of sentencesOf(text)) {
        const mine = tokens(sentence);
        const said = seen.some(
          (other) =>
            other.owner !== owner(source) &&
            [...mine].filter((t) => other.tokens.has(t)).length / Math.max(1, Math.min(mine.size, other.tokens.size)) >=
              SAID_ELSEWHERE
        );
        if (said) repeated += countWords(sentence);
        seen.push({ owner: owner(source), tokens: mine });
      }
    }
  }
  return repeated;
}

export function readingStats(b: ReviewBundle): ReadingStats {
  const pages = pagesOf(b);
  const perPage = pages.map((p) => ({ name: p.name, words: p.texts.reduce((n, t) => n + countWords(t.text), 0) }));
  const words = perPage.reduce((n, p) => n + p.words, 0);
  return {
    changedLines: b.files.reduce((n, f) => n + f.additions + f.deletions, 0),
    pages: perPage,
    words,
    minutes: words / WPM,
    repeated: repeatedWords(pages),
  };
}
