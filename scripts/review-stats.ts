// How much a reviewer reads in a review, page by page along the review's path, and how much of
// it is said twice. For comparing reviews and prompt changes:
//
//   node scripts/review-stats.ts <bundle.json>... [--pages]
//
// The PR's description isn't counted: it is the author's text, not the review's. Bundles in the
// layer-by-layer format (stated intent, delivered, scope notes, a details layer) are counted along
// that format's path: every layer in turn, each group's page on layers 2 and 3.
import { readFileSync } from "node:fs";

/** Reading speed, words per minute. */
const WPM = 230;
/** A sentence counts as said elsewhere when this share of its words is in a sentence of another text. */
const SAID_ELSEWHERE = 0.6;

// The bundle as far as the count needs it, in both formats.
interface Text {
  id: string;
  text: string;
}
interface Question {
  id: string;
  title: string;
  layer: string;
  groupId?: string;
  context?: string;
  question?: string;
  options?: { label?: string; description?: string }[];
}
interface Group {
  id: string;
  title: string;
  summary?: string;
  triage: { level: string; reason?: string };
  outline?: unknown[];
}
interface Bundle {
  pr: { owner: string; repo: string; number: number };
  round: { number: number };
  files: { additions?: number; deletions?: number }[];
  groups: Group[];
  questions: Question[];
  warnings?: (Text & { groupId: string })[];
  feedbackChecks?: { id: string; explanation: string }[];
  layers: {
    bigPicture: {
      explanation?: string;
      mismatches?: { text: string }[];
      statedIntent?: string;
      delivered?: string;
      scopeNotes?: string[];
      visuals?: { id: string; kind: string; caption?: string }[];
    };
    architecture: { explanation?: string };
    details?: { explanation?: string; blindSpots?: string[] };
  };
}

interface Page {
  name: string;
  /** The texts on the page, each with where it comes from. */
  texts: { source: string; text: string }[];
}

const words = (text: string) => text.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;

const decision = (q: Question): Page["texts"] => [
  { source: `q:${q.id}:context`, text: q.context ?? "" },
  { source: `q:${q.id}:question`, text: q.question ?? "" },
  ...(q.options ?? []).flatMap((o) => [
    { source: `q:${q.id}:label`, text: o.label ?? "" },
    { source: `q:${q.id}:option`, text: o.description ?? "" },
  ]),
];

const groupHeader = (g: Group): Page["texts"] => [
  { source: `g:${g.id}:summary`, text: g.summary ?? "" },
  { source: `g:${g.id}:reason`, text: g.triage.reason ?? "" },
];

const captions = (bigPicture: Bundle["layers"]["bigPicture"]): Page["texts"] =>
  (bigPicture.visuals ?? []).flatMap((v) =>
    v.kind !== "screenshot" && v.caption ? [{ source: `visual:${v.id}`, text: v.caption }] : []
  );

/** The pages of a review that goes group by group. */
function groupPath(b: Bundle): Page[] {
  const { bigPicture, architecture } = b.layers;
  const { questions } = b;
  const of = (layer: string, groupId?: string) =>
    questions.filter((q) => q.layer === layer && (groupId === undefined ? !q.groupId : q.groupId === groupId));
  const pages: Page[] = [
    {
      name: "Big picture",
      texts: [
        { source: "explanation", text: bigPicture.explanation ?? "" },
        ...(bigPicture.mismatches ?? []).map((m, i) => ({ source: `mismatch:${i}`, text: m.text })),
        ...captions(bigPicture),
      ],
    },
    ...questions.filter((q) => q.layer === "big-picture").map((q) => ({ name: `  ${q.title}`, texts: decision(q) })),
    { name: "Structure", texts: [{ source: "structure", text: architecture.explanation ?? "" }] },
    ...of("architecture").map((q) => ({ name: `  ${q.title}`, texts: decision(q) })),
  ];
  for (const g of b.groups) {
    if (g.triage.level === "verified-harmless") continue;
    pages.push({ name: g.title, texts: groupHeader(g) });
    for (const q of of("architecture", g.id)) pages.push({ name: `  ${q.title}`, texts: decision(q) });
    const details = of("details", g.id);
    if (g.triage.level === "needs-you" || details.length > 0) {
      const warnings = (b.warnings ?? []).filter((w) => w.groupId === g.id);
      pages.push({ name: "  Details", texts: warnings.map((w) => ({ source: `w:${w.id}`, text: w.text })) });
      for (const q of details) pages.push({ name: `    ${q.title}`, texts: decision(q) });
    }
  }
  pages.push(...of("details").map((q) => ({ name: q.title, texts: decision(q) })));
  return pages;
}

/** The pages of a review that went layer by layer. */
function layerPath(b: Bundle): Page[] {
  const { bigPicture, architecture, details } = b.layers;
  const { questions, groups } = b;
  const groupList = groups.flatMap((g) => [
    { source: `g:${g.id}:title`, text: g.title },
    { source: `g:${g.id}:reason`, text: g.triage.reason ?? "" },
  ]);
  const pages: Page[] = [
    {
      name: "Big picture",
      texts: [
        { source: "explanation", text: bigPicture.explanation ?? "" },
        { source: "statedIntent", text: bigPicture.statedIntent ?? "" },
        { source: "delivered", text: bigPicture.delivered ?? "" },
        ...(bigPicture.scopeNotes ?? []).map((n, i) => ({ source: `scope:${i}`, text: n })),
        ...captions(bigPicture),
      ],
    },
    ...questions.filter((q) => q.layer === "big-picture").map((q) => ({ name: `  ${q.title}`, texts: decision(q) })),
  ];
  for (const layer of ["architecture", "details"]) {
    pages.push(
      layer === "architecture"
        ? {
            name: "Architecture",
            texts: [{ source: "architecture", text: architecture.explanation ?? "" }, ...groupList],
          }
        : {
            name: "Details",
            texts: [
              { source: "details", text: details?.explanation ?? "" },
              ...(details?.blindSpots ?? []).map((spot, i) => ({ source: `blind:${i}`, text: spot })),
              ...groupList,
              ...(b.feedbackChecks ?? []).map((f) => ({ source: `fc:${f.id}`, text: f.explanation })),
            ],
          }
    );
    for (const g of groups) {
      const own = questions.filter((q) => q.layer === layer && q.groupId === g.id);
      if (layer === "architecture" && (g.outline ?? []).length === 0 && own.length === 0) continue;
      const warnings = layer === "details" ? (b.warnings ?? []).filter((w) => w.groupId === g.id) : [];
      pages.push({
        name: `${layer === "architecture" ? "A" : "D"} ${g.title}`,
        texts: [...groupHeader(g), ...warnings.map((w) => ({ source: `w:${w.id}`, text: w.text }))],
      });
      for (const q of own) pages.push({ name: `  ${q.title}`, texts: decision(q) });
    }
    pages.push(
      ...questions.filter((q) => q.layer === layer && !q.groupId).map((q) => ({ name: q.title, texts: decision(q) }))
    );
  }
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
    .filter((s) => words(s) > 3);
const tokens = (sentence: string) =>
  new Set(
    [...sentence.toLowerCase().matchAll(/[a-z0-9_.\-/]+/g)].map((m) => m[0]).filter((t) => t.length > 2 && !STOP.has(t))
  );

/**
 * Words read in sentences that mostly say what an earlier sentence of another text said, and texts
 * shown again on a later page.
 */
function repeatedWords(pages: Page[]): number {
  // Sentences of the same decision or group (its question and its context) don't count against each other.
  const owner = (source: string) => source.split(":").slice(0, 2).join(":");
  const shown = new Set<string>();
  const seen: { owner: string; tokens: Set<string> }[] = [];
  let repeated = 0;
  for (const page of pages) {
    for (const { source, text } of page.texts) {
      if (shown.has(source)) {
        repeated += words(text);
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
        if (said) repeated += words(sentence);
        seen.push({ owner: owner(source), tokens: mine });
      }
    }
  }
  return repeated;
}

function stats(path: string, showPages: boolean) {
  const b = JSON.parse(readFileSync(path, "utf8")) as Bundle;
  const old = "statedIntent" in b.layers.bigPicture || "details" in b.layers;
  const pages = old ? layerPath(b) : groupPath(b);
  const perPage = pages.map((p) => ({ name: p.name, words: p.texts.reduce((n, t) => n + words(t.text), 0) }));
  const total = perPage.reduce((n, p) => n + p.words, 0);
  const lines = b.files.reduce((n, f) => n + (f.additions ?? 0) + (f.deletions ?? 0), 0);
  const repeated = repeatedWords(pages);
  console.log(
    `${b.pr.owner}/${b.pr.repo}#${b.pr.number} round ${b.round.number} (${old ? "layer by layer" : "group by group"})`
  );
  console.log(
    `  ${lines} changed lines, ${pages.length} pages, ${total} words, ${(total / WPM).toFixed(1)} min, ${repeated} words (${Math.round((100 * repeated) / Math.max(1, total))}%) said elsewhere`
  );
  if (showPages) for (const p of perPage) console.log(`  ${String(p.words).padStart(5)}  ${p.name}`);
}

const args = process.argv.slice(2);
const files = args.filter((a) => !a.startsWith("--"));
if (files.length === 0) {
  console.error("Usage: node scripts/review-stats.ts <bundle.json>... [--pages]");
  process.exit(2);
}
for (const file of files) stats(file, args.includes("--pages"));
