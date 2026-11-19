import { createHash } from "node:crypto";
import {
  Visual,
  type Anchor,
  type CodeSnippet,
  type FileChange,
  type Group,
  type Hunk,
  type ModelRun,
  type OutlineEntry,
  type FeedbackCheck,
  type Mismatch,
  type Question,
  type QuestionOption,
  type Warning,
  type WritingStyle,
} from "@revonion/schema";
import type { z } from "zod";
import {
  basicAnalyzer,
  contentHash,
  provenGroups,
  slug,
  type Analysis,
  type AnalysisInput,
  type Analyzer,
  type EarlierDecision,
} from "../analyzer.ts";
import { Git } from "../git.ts";
import { resolveAnchor, resolveSnippet, SourceFiles, type RawAnchor } from "./anchors.ts";
import { briefOf, feedbackCheck, feedbackDecision, threadsToCheck, THREADS_PER_CALL } from "./feedback.ts";
import {
  acrossPrompt,
  editPrompt,
  glancePrompt,
  investigatePrompt,
  mapPrompt,
  polishPrompt,
  systemPrompts,
  feedbackPrompt,
  type Candidate,
  type GroupBrief,
} from "./prompts.ts";
import { budgetsFor, DEFAULT_STYLE, styleProblems, type Budgets } from "./style.ts";
import { ModelError, type Effort, type ModelRequest, type Runtime } from "./runtime.ts";
import {
  EditOutputSchema,
  EvidenceOutputSchema,
  FeedbackOutputSchema,
  InvestigateOutputSchema,
  jsonSchema,
  MapOutputSchema,
  PatternsOutputSchema,
  PolishOutputSchema,
  type AcrossOutput,
  type EditOutput,
  type InvestigateOutput,
  type MapOutput,
  type RawOutlineEntry,
} from "./schemas.ts";

// The AI analyzer: map the PR (groups, big picture, whether to build it), then one pass per point a
// human is needed for: the risks of every group that needs a human, the patterns the PR sets and
// its evidence across the whole PR (reading the repository); then edit the questions into one
// review. The model only points at code; every pointer is checked against the code before it goes
// into the review.

export type Pass = "map" | "investigate" | "glance" | "patterns" | "evidence" | "feedback" | "edit" | "polish";

const EFFORT: Record<Pass, Effort> = {
  map: "medium",
  investigate: "high",
  glance: "low",
  patterns: "medium",
  evidence: "medium",
  feedback: "medium",
  edit: "medium",
  polish: "low",
};

/**
 * How much of the cost limit each pass of step 2 may take, relative to a group's investigation:
 * the passes across the PR read all of it, a glance only checks that a group is trivial.
 * From measured runs: across passes cost about twice an investigation on large PRs.
 */
const WEIGHT = { patterns: 2.5, evidence: 2.5, investigate: 1, glance: 0.5 } as const;
/** A pass may take this much more than its share of what's left (never more than what's left). */
const HEADROOM = 1.5;

/** Texts the polish pass rewrites at most, in one call. */
const MAX_POLISH = 80;

/** Warnings per group at most: more would be a wall of text again, only in the code. */
const MAX_WARNINGS = 5;

/** The share of the cost limit kept for the edit pass, so the map and investigations can't use it up. */
const EDIT_RESERVE = 0.15;
/** The part of that reserve the edit pass leaves for the polish pass. */
const POLISH_RESERVE = 0.03;

export interface AiAnalyzerOptions {
  runtime: Runtime;
  /** The model for every pass, unless set per pass (default: the runtime's). */
  model?: string;
  models?: Partial<Record<Pass, string>>;
  /** Groups investigated at the same time (default: 4). */
  concurrency?: number;
  /**
   * Independent investigations of each group that needs a human (default: 1). One investigation
   * finds a different part of what there is to find each run; more of them together find more of
   * it, and so differ less from run to run, at their cost. The edit pass merges what they found.
   */
  investigations?: number;
  /** Stops spending past this estimated total in dollars (default: $5 per 1,000 changed lines, at least $2). */
  maxCostUsd?: number;
  /** How the texts are written (default: Simplified Technical English). */
  style?: WritingStyle;
  /** Stops the analysis: no pass starts after it, and the running one is stopped. */
  signal?: AbortSignal;
  /**
   * When the analysis can't start (e.g. Claude Code isn't there): true sorts the review without AI,
   * with a warning; false fails, so a caller can say why and try again (default: true).
   */
  fallBack?: boolean;
  /** Hears every pass's answer as it arrives, e.g. to see where an evaluation's findings come from. */
  onPass?: (answer: PassAnswer) => void;
}

/** One pass's answer, as the model gave it (after checking its shape). */
export interface PassAnswer {
  pass: Pass;
  /** What the run was about, e.g. the group it investigated. */
  label?: string;
  output: unknown;
}

/** A group as the AI analyzer builds it, with what the passes need along the way. */
interface Draft {
  group: Group;
  key: string;
  brief: GroupBrief;
  files: { file: FileChange; hunks: Hunk[] }[];
  /** The structure the map gave a routine or trivial group, kept if its investigation fails. */
  mapOutline: RawOutlineEntry[];
}

const hash = (...parts: string[]) => createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 12);

/** Runs `work` over `items`, at most `limit` at a time, in order of the results. */
async function inBatches<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = Array.from({ length: items.length });
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return results;
}

/** The key of the group for what the map left out; no key the model gives can look like it. */
const OTHER_KEY = "(other changes)";

/** The first id given to each key, for links by key (a key the model repeats links to its first group). */
const byKey = (drafts: Draft[]) => {
  const ids = new Map<string, string>();
  for (const d of drafts) if (!ids.has(d.key)) ids.set(d.key, d.group.id);
  return ids;
};

/**
 * The groups the map proposes, made whole: every hunk in exactly one group, every file placed.
 * `reserved` are group ids already taken (the proven-harmless groups, the kept ones); `known` are
 * keys of kept groups that `dependsOn` may name.
 */
function buildGroups(
  map: MapOutput,
  toGroup: FileChange[],
  reserved: Iterable<string>,
  known: ReadonlyMap<string, string> = new Map()
): Draft[] {
  const fileOfHunk = new Map(toGroup.flatMap((file) => file.hunks.map((hunk) => [hunk.id, { file, hunk }] as const)));
  const hunkless = new Set(toGroup.filter((f) => f.hunks.length === 0).map((f) => f.path));
  const claimed = new Set<string>();
  const ids = new Set<string>(reserved);
  const uniqueId = (base: string) => {
    let id = base;
    for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
    ids.add(id);
    return id;
  };

  const drafts = map.groups.flatMap((proposed) => {
    const hunkIds = [...new Set(proposed.hunkIds)].filter((id) => fileOfHunk.has(id) && !claimed.has(id));
    const paths = [...new Set(proposed.paths)].filter((p) => hunkless.has(p) && !claimed.has(p));
    if (hunkIds.length === 0 && paths.length === 0) return [];
    for (const id of [...hunkIds, ...paths]) claimed.add(id);
    return [{ proposed, hunkIds, paths, id: uniqueId(`g-${slug(proposed.key || proposed.title)}`) }];
  });

  // What the map left out goes to the group that has the rest of its file, else to "Other changes".
  const leftover: string[] = [];
  for (const id of fileOfHunk.keys()) {
    if (claimed.has(id)) continue;
    const path = fileOfHunk.get(id)!.file.path;
    const home = drafts.find((d) => d.hunkIds.some((h) => fileOfHunk.get(h)!.file.path === path));
    if (home) home.hunkIds.push(id);
    else leftover.push(id);
  }
  const leftoverPaths = [...hunkless].filter((p) => !claimed.has(p));
  if (leftover.length > 0 || leftoverPaths.length > 0) {
    drafts.push({
      proposed: {
        key: OTHER_KEY,
        title: "Other changes",
        summary: "Changes the analysis didn't sort into a group.",
        hunkIds: [],
        paths: [],
        triage: "needs-you",
        triageReason: "Not sorted by the analysis, so nothing here was judged.",
        dependsOn: [],
        outline: [],
        section: "",
      },
      hunkIds: leftover,
      paths: leftoverPaths,
      id: uniqueId("g-other"),
    });
  }

  const idOfKey = new Map<string, string>(known);
  for (const d of drafts) if (!idOfKey.has(d.proposed.key)) idOfKey.set(d.proposed.key, d.id);
  return drafts.map(({ proposed, hunkIds, paths, id }, order) => {
    const byFile = new Map<FileChange, Hunk[]>();
    for (const hunkId of hunkIds) {
      const { file, hunk } = fileOfHunk.get(hunkId)!;
      byFile.set(file, [...(byFile.get(file) ?? []), hunk]);
    }
    const files = toGroup.filter((f) => byFile.has(f)).map((file) => ({ file, hunks: byFile.get(file)! }));
    const reason = proposed.triageReason.trim() || "Flagged by the analysis.";
    return {
      key: proposed.key,
      brief: {
        key: proposed.key,
        title: proposed.title,
        summary: proposed.summary,
        triage: proposed.triage,
        triageReason: reason,
      },
      files,
      mapOutline: proposed.outline,
      group: {
        id,
        title: proposed.title,
        summary: proposed.summary,
        ...(proposed.section.trim() ? { section: proposed.section.trim() } : {}),
        order,
        triage: { level: proposed.triage, reason },
        hunkIds,
        paths,
        outline: [],
        dependsOn: proposed.dependsOn.flatMap((key) => {
          const dep = idOfKey.get(key);
          return dep && dep !== id ? [dep] : [];
        }),
        contentHash: contentHash(toGroup, new Set(hunkIds)),
      },
    };
  });
}

/**
 * A routine or trivial group that ends up with a decision of its own (one the edit pass put there, or earlier
 * feedback about its code) needs the reviewer after all. Big-picture decisions don't count: they
 * are asked up front, about the PR as a whole. Warnings don't either: they show in a routine
 * group's code too, and go to the author without the reviewer deciding anything.
 */
export function needingYou(groups: Group[], questions: Question[]): Group[] {
  const decided = new Map<string, number>();
  for (const q of questions) {
    if (q.layer !== "big-picture" && q.groupId) decided.set(q.groupId, (decided.get(q.groupId) ?? 0) + 1);
  }
  return groups.map((g) => {
    const decisions = decided.get(g.id) ?? 0;
    if ((g.triage.level !== "routine" && g.triage.level !== "trivial") || decisions === 0) return g;
    const reason = decisions === 1 ? "A decision about it follows." : `${decisions} decisions about it follow.`;
    return { ...g, triage: { level: "needs-you", reason } };
  });
}

/** Groups from which a PR's groups are put into sections. */
export const SECTIONS_FROM = 6;

/**
 * The groups with their sections made whole: only from SECTIONS_FROM groups the reviewer goes
 * through (proven-harmless ones come last and have no section). A section is a run of consecutive
 * groups with the same title; a group without one joins the run before it, and a run of one group
 * joins its neighbour. One section over everything says nothing, so then there are none.
 */
export function sectioned(groups: Group[]): Group[] {
  const strip = (g: Group): Group => {
    const { section: _, ...rest } = g;
    return rest;
  };
  const reviewed = groups.filter((g) => g.triage.level !== "verified-harmless");
  const rest = groups.filter((g) => g.triage.level === "verified-harmless").map(strip);
  if (reviewed.length < SECTIONS_FROM) return [...reviewed.map(strip), ...rest];
  // Runs of consecutive groups with the same title.
  const runs: { title: string; groups: Group[] }[] = [];
  for (const group of reviewed) {
    const title = group.section?.trim() ?? "";
    const last = runs.at(-1);
    if (last && (title === "" || title === last.title)) last.groups.push(group);
    else runs.push({ title, groups: [group] });
  }
  // A first run without a title, or a run of one group, joins its neighbour.
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i]!;
    if (runs.length > 1 && (run.groups.length < 2 || run.title === "")) {
      const into = i > 0 ? runs[i - 1]! : runs[i + 1]!;
      if (i > 0) into.groups.push(...run.groups);
      else into.groups.unshift(...run.groups);
      runs.splice(i, 1);
      i = -1;
    }
  }
  // Neighbours that now share a title are one run; one title over everything is no section.
  for (let i = runs.length - 1; i > 0; i--) {
    if (runs[i]!.title === runs[i - 1]!.title) runs[i - 1]!.groups.push(...runs.splice(i, 1)[0]!.groups);
  }
  if (new Set(runs.map((run) => run.title)).size < 2) return [...reviewed.map(strip), ...rest];
  return [...runs.flatMap((run) => run.groups.map((g) => ({ ...g, section: run.title }))), ...rest];
}

/** What the last round leaves standing: its groups whose code didn't change, and their decisions. */
interface Kept {
  groups: Group[];
  /** Their decisions the reviewer didn't answer yet: asked again as they are. */
  questions: Question[];
  /** Open decisions about the PR as a whole: asked again when the big picture is kept. */
  scope: Question[];
  /** Their warnings the reviewer didn't dismiss or comment on. */
  warnings: Warning[];
  /** Decisions the reviewer answered in earlier rounds, so they aren't asked again. */
  answered: EarlierDecision[];
  /** Every group the last round analysed is kept: its big picture and architecture hold. */
  everything: boolean;
}

/**
 * The groups of the last round whose hunks are all still there, unchanged (same ids: same file,
 * lines and content): their analysis holds, so they're kept without asking the model again. Only
 * for a new commit (generating the same one again analyses everything anew), and only when the
 * last round was analysed by a model (groups sorted without one were never judged).
 */
export function keptFromLastRound(input: AnalysisInput, toGroup: FileChange[]): Kept {
  const { previous } = input;
  const decided = input.decided ?? [];
  const none = { groups: [], questions: [], scope: [], warnings: [], answered: decided, everything: false };
  if (!previous || previous.pr.headSha === input.pr.headSha) return { ...none, answered: [] };
  if (!previous.generator.model) return none;
  const hunks = new Set(toGroup.flatMap((f) => f.hunks.map((h) => h.id)));
  const hunkless = new Set(toGroup.filter((f) => f.hunks.length === 0).map((f) => f.path));
  const analysed = previous.groups.filter((g) => g.triage.level !== "verified-harmless");
  const groups = analysed
    .filter(
      (g) =>
        g.hunkIds.length + g.paths.length > 0 &&
        g.hunkIds.every((id) => hunks.has(id)) &&
        g.paths.every((path) => hunkless.has(path))
    )
    .map((g) => ({ ...g, sinceLastRound: "unchanged" as const }));
  const ids = new Set(groups.map((g) => g.id));
  const handled = new Set(input.handledWarnings ?? []);
  // Earlier feedback is checked anew each round; its decisions don't carry over.
  const open = previous.questions.filter((q) => q.kind !== "feedback" && !decided.some((d) => d.questionId === q.id));
  return {
    groups,
    questions: open.filter((q) => q.groupId && ids.has(q.groupId)),
    scope: open.filter((q) => !q.groupId),
    warnings: previous.warnings.filter((w) => ids.has(w.groupId) && !handled.has(w.id)),
    answered: decided,
    everything: groups.length === analysed.length,
  };
}

/** The files with the hunks (and hunkless files) that kept groups don't hold. */
function notKept(toGroup: FileChange[], kept: Group[]): FileChange[] {
  const hunks = new Set(kept.flatMap((g) => g.hunkIds));
  const paths = new Set(kept.flatMap((g) => g.paths));
  return toGroup.flatMap((file) => {
    if (file.hunks.length === 0) return paths.has(file.path) ? [] : [file];
    const left = file.hunks.filter((h) => !hunks.has(h.id));
    return left.length === 0 ? [] : [{ ...file, hunks: left }];
  });
}

/** The map's diagrams as visuals, keeping only nodes and links that hold together. */
function buildDiagrams(map: MapOutput, groupIdOfKey: ReadonlyMap<string, string>): Visual[] {
  return map.diagrams.flatMap((diagram, index) => {
    const nodes = diagram.nodes.map((node) => {
      const groupId = groupIdOfKey.get(node.groupKey);
      return {
        id: node.id,
        label: node.label,
        shape: node.shape,
        change: node.change,
        ...(groupId ? { groupId } : {}),
      };
    });
    const nodeIds = new Set(nodes.map((n) => n.id));
    const links = diagram.links.filter((l) => nodeIds.has(l.from) && nodeIds.has(l.to));
    const caption = diagram.caption.trim() ? { caption: diagram.caption } : {};
    const candidate =
      diagram.kind === "flow"
        ? {
            kind: "flow-diagram",
            id: `d-${index + 1}`,
            title: diagram.title,
            ...caption,
            direction: diagram.direction,
            nodes,
            edges: links.map((l) => ({
              from: l.from,
              to: l.to,
              change: l.change,
              ...(l.label ? { label: l.label } : {}),
            })),
          }
        : {
            kind: "sequence-diagram",
            id: `d-${index + 1}`,
            title: diagram.title,
            ...caption,
            participants: nodes,
            messages: links.map((l) => ({ from: l.from, to: l.to, label: l.label, style: l.style, change: l.change })),
          };
    const parsed = Visual.safeParse(candidate);
    return parsed.success ? [parsed.data] : [];
  });
}

/** Options in the bundle's shape; the options one combines are named by label, kept by id. */
function optionsOf(options: MapOutput["scopeQuestions"][number]["options"]): QuestionOption[] {
  const idOf = (label: string) => {
    const index = options.findIndex((o) => o.label.trim() === label.trim());
    return index < 0 ? [] : [`o${index + 1}`];
  };
  return options.map((o, i) => ({
    id: `o${i + 1}`,
    label: o.label,
    ...(o.description.trim() ? { description: o.description } : {}),
    outcome: o.outcome,
    stopsReview: o.stopsReview,
    combines: o.combines.flatMap(idOf).filter((id) => id !== `o${i + 1}`),
  }));
}

type ScopeQuestion = MapOutput["scopeQuestions"][number];
type GroupQuestion = InvestigateOutput["questions"][number] | Omit<AcrossOutput["questions"][number], "groupKey">;

/** A question on its way into the review: what the model said, with its group. */
interface Pending {
  candidateId: string;
  draft?: Draft;
  /** The group of the last round it is about, when it is about one kept as it was. */
  keptGroupId?: string;
  question: (ScopeQuestion & { kind: "scope"; layer: "big-picture" }) | GroupQuestion;
}

export function aiAnalyzer(options: AiAnalyzerOptions): Analyzer {
  const { runtime } = options;
  const modelFor = (pass: Pass) => options.models?.[pass] ?? options.model ?? runtime.defaultModel;
  const style = options.style ?? DEFAULT_STYLE;
  const system = systemPrompts(style);
  return {
    name: `ai: ${modelFor("investigate")} via ${runtime.name}`,
    readsCheckout: true,
    async analyze(input: AnalysisInput): Promise<Analysis> {
      const progress = input.progress ?? (() => {});
      const runs: ModelRun[] = [];
      const warnings: string[] = [];
      // Runs that ended without reporting a cost (a timeout) count with the most they were allowed.
      let unreported = 0;
      const spent = () => runs.reduce((sum, r) => sum + r.costUsd, 0);
      const committed = () => spent() + unreported;
      const toGroup = input.files.filter((f) => !input.proofs.has(f.path));
      const changedLines = toGroup.reduce((n, f) => n + f.additions + f.deletions, 0);
      const cap = options.maxCostUsd ?? Math.max(2, (5 * changedLines) / 1000);
      const dollars = (n: number) => `$${n.toFixed(2)}`;

      /** Runs a pass and parses its answer; the cost is recorded either way. */
      const call = async <T>(
        pass: Pass,
        schema: z.ZodType<T>,
        request: Omit<ModelRequest, "pass" | "schema" | "model" | "effort" | "maxBudgetUsd">,
        share = 1
      ): Promise<T> => {
        options.signal?.throwIfAborted();
        // The reserve is for the last passes (edit, polish).
        const reserve = pass === "polish" ? 0 : pass === "edit" ? POLISH_RESERVE : EDIT_RESERVE;
        const remaining = cap - committed() - cap * reserve;
        if (remaining < 0.01) throw new ModelError(`the cost limit of ${dollars(cap)} is reached`);
        // Whole cents, rounded down (with room for floating-point error, so 0.55 stays 0.55).
        const maxBudgetUsd = Math.max(0.01, Math.floor((remaining / share) * 100 + 1e-6) / 100);
        try {
          const { output, run } = await runtime.run(
            {
              ...request,
              pass,
              schema: jsonSchema(schema),
              model: modelFor(pass),
              effort: EFFORT[pass],
              maxBudgetUsd,
            },
            input.root,
            options.signal
          );
          const parsed = schema.safeParse(output);
          if (!parsed.success) throw new ModelError(`the ${pass} answer doesn't have the expected shape`, run);
          runs.push(run);
          options.onPass?.({ pass, ...(request.label ? { label: request.label } : {}), output: parsed.data });
          return parsed.data;
        } catch (error) {
          if (error instanceof ModelError && error.run) runs.push(error.run);
          else unreported += maxBudgetUsd;
          throw error;
        }
      };

      if (toGroup.length === 0) {
        const basic = await basicAnalyzer.analyze(input);
        const all = "Everything in this PR is proven harmless by the tooling; there was nothing for the AI to judge.";
        return {
          ...basic,
          layers: { ...basic.layers, bigPicture: { ...basic.layers.bigPicture, explanation: all } },
        };
      }

      // Round 2 on: groups whose code didn't change keep their analysis; only the rest is analysed.
      const kept = keptFromLastRound(input, toGroup);
      const fresh = notKept(toGroup, kept.groups);
      // Nothing to analyse, and nothing of the last round gone: its big picture and architecture hold.
      const unchanged = fresh.length === 0 && kept.everything;
      const keptBriefs: GroupBrief[] = kept.groups.map((g) => ({
        key: g.id,
        title: g.title,
        summary: g.summary,
        triage: g.triage.level,
        triageReason: g.triage.reason,
      }));
      const { previous } = input;
      if (previous && kept.groups.length > 0) {
        progress(`  ${kept.groups.length} group(s) unchanged since round ${previous.round.number}, kept as they were`);
      }

      // 1 · Map (when nothing changed since the last round, its big picture holds)
      let map: MapOutput;
      try {
        if (unchanged && previous) {
          const { explanation, mismatches } = previous.layers.bigPicture;
          map = {
            groups: [],
            diagrams: [],
            scopeQuestions: [],
            bigPicture: {
              explanation,
              mismatches: mismatches.map((m) => ({ kind: m.kind, text: m.text, groupKeys: m.groupIds })),
            },
          };
        } else {
          progress(`Mapping the PR with ${modelFor("map")} (limit ${dollars(cap)})…`);
          map = await call("map", MapOutputSchema, {
            system: system.map,
            // The map makes the groups, so it gets the budgets of a PR with a few.
            prompt: mapPrompt(input, fresh, budgetsFor({ changedLines, groups: 2 }, style), keptBriefs),
            explore: false,
          });
        }
      } catch (error) {
        if (options.fallBack === false || options.signal?.aborted) throw error;
        const basic = await basicAnalyzer.analyze(input);
        return {
          ...basic,
          runtime: runtime.name,
          runs,
          warnings: [`The AI analysis failed, so this review is sorted without it: ${(error as Error).message}`],
        };
      }
      const proven = provenGroups(input, 0);
      const keptIds = new Map(kept.groups.map((g) => [g.id, g.id]));
      const drafts = buildGroups(map, fresh, [...proven.map((g) => g.id), ...keptIds.keys()], keptIds);
      if (previous && previous.pr.headSha !== input.pr.headSha) {
        const before = new Set(previous.files.map((f) => f.path));
        for (const d of drafts) {
          d.group.sinceLastRound = d.files.some(({ file }) => before.has(file.path)) ? "changed" : "new";
        }
      }
      const groupIdOfKey = new Map([...keptIds, ...byKey(drafts)]);
      const budgets: Budgets = budgetsFor({ changedLines, groups: drafts.length + kept.groups.length }, style);
      progress(`  ${drafts.length} group(s) to analyse, ${dollars(spent())} so far`);

      // 2 · One pass per point a human is needed for, a few at a time: the risks of every group,
      // and across the whole PR the patterns it sets and its evidence. The map's first guess only
      // sets how deep a group is looked at: a group it judged trivial gets a short look first, and
      // the full investigation unless that look confirms it.
      const toInvestigate = drafts.filter((d) => d.group.triage.level !== "trivial");
      const toGlance = drafts.filter((d) => d.group.triage.level === "trivial");
      progress(
        `Investigating ${toInvestigate.length} group(s), glancing at ${toGlance.length} trivial one(s), the patterns and the evidence with ${modelFor("investigate")}…`
      );
      const times = Math.max(1, Math.floor(options.investigations ?? 1));
      type Task = { pass: "investigate" | "glance"; draft: Draft } | { pass: "patterns" | "evidence" };
      const tasks: Task[] = [
        // The passes across the PR take longest, so they start first.
        ...(drafts.length > 0 ? (["patterns", "evidence"] as const).map((pass) => ({ pass })) : []),
        ...Array.from({ length: times }, () =>
          toInvestigate.map((draft) => ({ pass: "investigate" as const, draft }))
        ).flat(),
        ...toGlance.map((draft) => ({ pass: "glance" as const, draft })),
      ];
      const about = map.bigPicture.explanation;
      // What's left of the cost limit is shared by the passes still to finish, by their size, with
      // headroom: most spend well under their share, so one that needs more gets what others leave.
      let open = tasks.reduce((sum, task) => sum + WEIGHT[task.pass], 0);
      const shareOf = (pass: keyof typeof WEIGHT) => Math.max(1, open / (WEIGHT[pass] * HEADROOM));
      type Done = { task: Task; found?: InvestigateOutput; across?: AcrossOutput };
      const done = await inBatches(tasks, options.concurrency ?? 4, async (task): Promise<Done> => {
        try {
          if (!("draft" in task)) {
            const request = {
              system: system[task.pass],
              prompt: acrossPrompt(
                input,
                drafts.map((d) => ({ brief: d.brief, files: d.files })),
                keptBriefs,
                about,
                budgets
              ),
              explore: true,
            };
            const share = shareOf(task.pass);
            const across: AcrossOutput =
              task.pass === "patterns"
                ? await call("patterns", PatternsOutputSchema, request, share)
                : await call("evidence", EvidenceOutputSchema, request, share);
            progress(`  ${task.pass}: ${across.questions.length} question(s)`);
            return { task, across };
          }
          const { draft } = task;
          const others = [...drafts.filter((d) => d !== draft).map((d) => d.brief), ...keptBriefs];
          const investigate = () =>
            call(
              "investigate",
              InvestigateOutputSchema,
              {
                label: draft.group.title,
                system: system.investigate,
                prompt: investigatePrompt(input, draft.brief, draft.files, others, about, budgets),
                explore: true,
              },
              shareOf("investigate")
            );
          if (task.pass === "glance") {
            const glanced = await call(
              "glance",
              InvestigateOutputSchema,
              {
                label: draft.group.title,
                system: system.glance,
                prompt: glancePrompt(input, draft.brief, draft.files, others, about, budgets),
                explore: true,
              },
              shareOf("glance")
            );
            // Confirmed: trivial it stays. Otherwise the look found what it can't judge in passing.
            if (glanced.triage === "trivial" && glanced.questions.length === 0) {
              progress(`  ${draft.group.title}: trivial`);
              return { task, found: glanced };
            }
            progress(`  ${draft.group.title}: not trivial, investigating`);
            try {
              const found = await investigate();
              progress(`  ${draft.group.title}: ${found.questions.length} question(s)`);
              return { task, found };
            } catch (error) {
              options.signal?.throwIfAborted();
              // What the short look found stands, at least routine: it wasn't trivial.
              warnings.push(`Couldn't investigate "${draft.group.title}" further: ${(error as Error).message}`);
              return { task, found: { ...glanced, triage: glanced.triage === "trivial" ? "routine" : glanced.triage } };
            }
          }
          const found = await investigate();
          progress(`  ${draft.group.title}: ${found.questions.length} question(s)`);
          return { task, found };
        } catch (error) {
          options.signal?.throwIfAborted();
          const what =
            task.pass === "glance" || task.pass === "investigate"
              ? `look at "${task.draft.group.title}"`
              : `check the ${task.pass}`;
          warnings.push(`Couldn't ${what}: ${(error as Error).message}`);
          return { task };
        } finally {
          open -= WEIGHT[task.pass];
        }
      });
      const findings = done.flatMap(({ task, found }) =>
        task.pass === "investigate" || task.pass === "glance" ? [{ draft: task.draft, found }] : []
      );
      // What the passes across the PR raised, each on the group it names (one analysed now, or one
      // kept from the last round); a warning goes to the group with the file it points at, since it
      // shows in that group's code.
      const draftOfKey = new Map(drafts.toReversed().flatMap((d) => (d.key ? [[d.key, d] as const] : [])));
      const draftWithFile = (path: string) => drafts.find((d) => d.files.some(({ file }) => file.path === path));
      const across = done.flatMap((d) => (d.across ? [d.across] : []));
      const acrossQuestions = across.flatMap((a) =>
        a.questions.map(({ groupKey, ...question }) => ({
          draft: draftOfKey.get(groupKey),
          ...(keptIds.has(groupKey) ? { keptGroupId: groupKey } : {}),
          question,
        }))
      );
      const acrossWarnings = across.flatMap((a) =>
        a.warnings.flatMap(({ groupKey, ...warning }) => {
          const draft = draftWithFile(warning.anchor.path) ?? draftOfKey.get(groupKey);
          return draft ? [{ draft, warning }] : [];
        })
      );

      // Feedback: open conversations written on older commits, checked against the code now.
      const git = new Git(input.root);
      const toCheck = threadsToCheck(input.threads ?? [], input.pr.headSha);
      const briefed = (
        await Promise.all(
          toCheck.map(async (thread, i) => {
            const made = await briefOf(git, thread, `t${i + 1}`, input.pr.headSha).catch(() => null);
            return made ? [{ thread, ...made }] : [];
          })
        )
      ).flat();
      const batches = Array.from({ length: Math.ceil(briefed.length / THREADS_PER_CALL) }, (_, i) =>
        briefed.slice(i * THREADS_PER_CALL, (i + 1) * THREADS_PER_CALL)
      );
      if (briefed.length > 0) progress(`Checking ${briefed.length} earlier comment(s) with ${modelFor("feedback")}…`);
      let unchecked = batches.length;
      const checked = (
        await inBatches(batches, options.concurrency ?? 4, async (batch) => {
          try {
            const found = await call(
              "feedback",
              FeedbackOutputSchema,
              {
                label: `${batch.length} earlier comment(s)`,
                system: system.feedback,
                prompt: feedbackPrompt(
                  input,
                  batch.map((b) => b.brief),
                  budgets
                ),
                explore: false,
              },
              Math.max(1, unchecked)
            );
            return found.checks.flatMap((output) => {
              const item = batch.find((b) => b.brief.id === output.thread);
              return item ? [{ ...item, output }] : [];
            });
          } catch (error) {
            options.signal?.throwIfAborted();
            warnings.push(`Couldn't check ${batch.length} earlier comment(s): ${(error as Error).message}`);
            return [];
          } finally {
            unchecked--;
          }
        })
      ).flat();

      const code = new SourceFiles(git, input.pr.mergeBaseSha ?? input.pr.baseSha, input.pr.headSha, input.files);
      const resolveAll = async (raw: RawAnchor[]) =>
        (await Promise.all(raw.map((a) => resolveAnchor(a, code)))).filter((a): a is Anchor => a !== null);

      /** A group's structure, with the anchors that match the code. */
      const outlineOf = async (raw: RawOutlineEntry[]) => {
        const outline: OutlineEntry[] = [];
        for (const entry of raw) {
          const anchor = await resolveAnchor(entry.anchor, code);
          if (!anchor) continue;
          outline.push({
            kind: entry.kind,
            name: entry.name,
            change: entry.change,
            anchor,
            ...(entry.signature.trim() ? { signature: entry.signature } : {}),
          });
        }
        return outline;
      };
      // A group's structure is its investigation's, or the map's when the investigation failed.
      for (const draft of drafts) draft.group.outline = await outlineOf(draft.mapOutline);
      // What a group's first investigation says about it: triage, outline. (Further ones only add
      // questions and warnings.)
      const judged = new Set<Draft>();
      for (const { draft, found } of findings) {
        if (!found || judged.has(draft)) continue;
        judged.add(draft);
        draft.group.triage = { level: found.triage, reason: found.triageReason.trim() || draft.group.triage.reason };
        if (found.outline.length > 0) draft.group.outline = await outlineOf(found.outline);
      }
      // A group the map guessed trivial whose short look failed isn't confirmed: it's walked as routine.
      for (const draft of toGlance) {
        if (judged.has(draft)) continue;
        draft.group.triage = { level: "routine", reason: "Looks trivial from the diff, but couldn't be checked." };
      }

      // 3 · Edit: one review out of all candidate questions.
      const pending: Pending[] = [
        ...map.scopeQuestions.map((q, i) => ({
          candidateId: `c${i + 1}`,
          question: { ...q, kind: "scope" as const, layer: "big-picture" as const },
        })),
        ...[
          ...findings.flatMap(({ draft, found }) =>
            (found?.questions ?? []).map((question): Omit<Pending, "candidateId"> => ({ draft, question }))
          ),
          ...acrossQuestions,
        ].map((p, i) => ({ ...p, candidateId: `c${map.scopeQuestions.length + i + 1}` })),
      ];
      const warningCandidates = [
        ...findings.flatMap(({ draft, found }) => (found?.warnings ?? []).map((warning) => ({ draft, warning }))),
        ...acrossWarnings,
      ].map((c, i) => ({ ...c, id: `w${i + 1}` }));
      const candidates: Candidate[] = pending.map(({ candidateId, draft, question }) => ({
        id: candidateId,
        kind: question.kind,
        layer: question.layer,
        group: draft?.group.title ?? "(the PR as a whole)",
        title: question.title,
        question: question.question,
        context: question.context,
        options: question.options.map((o) => `${o.label} (${o.outcome})`),
        priority: question.priority,
      }));
      const mismatchBriefs = map.bigPicture.mismatches.map((m, i) => ({ id: `m${i + 1}`, kind: m.kind, text: m.text }));
      let edit: EditOutput;
      try {
        if (unchanged && previous) {
          // Nothing new to edit: the last round's structure and mismatches hold.
          edit = {
            choices: [],
            questions: [],
            warnings: [],
            mismatches: mismatchBriefs.map((m) => m.id),
            architectureExplanation: previous.layers.architecture.explanation,
          };
        } else {
          progress(`Editing ${candidates.length} candidate question(s) with ${modelFor("edit")}…`);
          edit = await call("edit", EditOutputSchema, {
            system: system.edit,
            prompt: editPrompt(
              input,
              map.bigPicture.explanation,
              mismatchBriefs,
              [...drafts.map((d) => d.group), ...kept.groups].map((g) => ({
                title: g.title,
                summary: g.summary,
                triage: g.triage.level,
              })),
              candidates,
              warningCandidates.map(({ id, draft, warning: { text, anchor } }) => ({
                id,
                group: draft.group.title,
                text,
                at: `${anchor.path}:${anchor.startLine}-${anchor.endLine}`,
              })),
              budgets,
              { kept: kept.questions.map((q) => ({ title: q.title, question: q.question })), answered: kept.answered }
            ),
            explore: false,
          });
        }
      } catch (error) {
        options.signal?.throwIfAborted();
        warnings.push(`Couldn't edit the questions, so all of them are kept: ${(error as Error).message}`);
        edit = {
          choices: [],
          warnings: warningCandidates.map(({ id, warning }) => ({ from: [id], text: warning.text })),
          questions: pending.map(({ candidateId, question }) => ({
            from: [candidateId],
            kind: question.kind,
            layer: question.layer,
            title: question.title,
            context: question.context,
            question: question.question,
            options: question.options,
            priority: question.priority,
          })),
          mismatches: mismatchBriefs.map((m) => m.id),
          architectureExplanation: "",
        };
      }

      // Decisions in the bundle's shape: each made of one or more candidates (merged by the edit
      // pass), every anchor checked. A decision about code that isn't there is dropped.
      const byCandidate = new Map(pending.map((p) => [p.candidateId, p]));
      const evidenceIds = new Set(input.evidence.map((e) => e.id));
      const questions: Question[] = [];
      let dropped = 0;
      for (const decision of edit.questions) {
        // Each candidate counts once, in the first decision that lists it.
        const sources = decision.from.flatMap((id) => {
          const item = byCandidate.get(id);
          byCandidate.delete(id);
          return item ? [item] : [];
        });
        // A merged decision is of the kind the edit pass gave it, one of its candidates' kinds (else
        // the first candidate's): it decides what the decision shows, e.g. the existing way for a
        // pattern. That candidate leads; the group is the first one a candidate has. The evidence of
        // the PR is one decision about all of it: it has a group only when all its candidates do.
        const lead = sources.find((s) => s.question.kind === decision.kind) ?? sources[0];
        if (!lead) continue;
        const groupsOf = new Set(sources.map((s) => s.draft?.group.id ?? s.keptGroupId));
        const prWide = lead.question.kind === "evidence" && (groupsOf.size > 1 || groupsOf.has(undefined));
        const draft = prWide ? undefined : (lead.draft ?? sources.find((s) => s.draft)?.draft);
        const keptGroupId = prWide || draft ? undefined : sources.find((s) => s.keptGroupId)?.keptGroupId;
        const groupId = draft?.group.id ?? keptGroupId;
        const raw = sources.flatMap((s) => s.question.anchors);
        const anchors = (await resolveAll(raw)).filter(
          (a, i, all) =>
            all.findIndex(
              (b) => b.path === a.path && b.side === a.side && b.startLine === a.startLine && b.endLine === a.endLine
            ) === i
        );
        if (raw.length > 0 && anchors.length === 0) {
          dropped++;
          continue;
        }
        // An atypical question needs the usual code to compare with; without it, it's asked as a risk.
        const related = (
          await Promise.all(
            sources
              .flatMap((s) => ("related" in s.question ? s.question.related : []))
              .map((a) => resolveSnippet(a, code))
          )
        ).filter((snippet): snippet is CodeSnippet => snippet !== null);
        const kind = lead.question.kind === "atypical" && related.length === 0 ? "risk" : lead.question.kind;
        const base = {
          id: `q-${hash(kind, draft?.key ?? keptGroupId ?? "", decision.title)}`,
          // Scope is decided in the big picture; anything else on the layer the edit pass chose.
          layer: kind === "scope" ? ("big-picture" as const) : decision.layer,
          ...(groupId ? { groupId } : {}),
          title: decision.title,
          context: decision.context,
          question: decision.question,
          options: optionsOf(decision.options),
          anchors,
          priority: decision.priority,
        };
        const risk = sources.map((s) => s.question).find((q) => q.kind === "risk");
        switch (kind) {
          case "scope":
            questions.push({ ...base, kind: "scope" });
            break;
          case "risk":
            questions.push({ ...base, kind: "risk", category: risk?.category ?? "other" });
            break;
          case "pattern":
            questions.push({ ...base, kind: "pattern", existing: related });
            break;
          case "atypical":
            questions.push({ ...base, kind: "atypical", typical: related });
            break;
          case "evidence":
            questions.push({
              ...base,
              kind: "evidence",
              evidenceIds: [
                ...new Set(sources.flatMap((s) => ("evidenceIds" in s.question ? s.question.evidenceIds : []))),
              ].filter((e) => evidenceIds.has(e)),
            });
            break;
        }
      }
      if (dropped > 0) warnings.push(`${dropped} question(s) dropped: the code they pointed at wasn't there.`);
      // Earlier feedback: a check for each conversation, a decision where it isn't clearly addressed.
      const hunkPath = new Map(toGroup.flatMap((f) => f.hunks.map((h) => [h.id, f.path] as const)));
      const groupWith = (path: string) =>
        drafts.find((d) => d.files.some(({ file }) => file.path === path))?.group.id ??
        kept.groups.find((g) => g.hunkIds.some((id) => hunkPath.get(id) === path))?.id;
      const feedbackChecks: FeedbackCheck[] = [];
      for (const { thread, before, output } of checked) {
        const check = feedbackCheck(thread, `fc-${hash(thread.id)}`, output, await resolveAll(output.anchors), before);
        feedbackChecks.push(check);
        const decision = feedbackDecision(check, output, groupWith(check.anchors[0]?.path ?? thread.path));
        // Feedback the reviewer accepted before isn't asked about again.
        const accepted = kept.answered.some((d) => d.questionId === decision?.id && d.optionId === "accept");
        if (decision && !accepted) questions.push(decision);
      }

      // The same question twice (same kind, group, title) is asked once; kept ones come too.
      // Decisions about the whole PR are asked anew when the PR changed: scope by the map, patterns
      // and evidence by the passes across the PR. Those run only with groups to analyse; without
      // any, the last round's stand.
      const keptPrWide = unchanged
        ? kept.scope
        : drafts.length === 0
          ? kept.scope.filter((q) => q.kind !== "scope")
          : [];
      const all = [...questions, ...kept.questions, ...keptPrWide];
      const unique = all.filter((q, i) => all.findIndex((o) => o.id === q.id) === i);

      // Warnings next to the code: made of candidate warnings, and of candidate questions no
      // decision took up (still in byCandidate); each at the first of their lines that is there.
      const warningById = new Map(warningCandidates.map((c) => [c.id, c]));
      const codeWarnings: Warning[] = [];
      const perGroup = new Map<string, number>();
      for (const made of edit.warnings) {
        const sources = made.from.flatMap((id) => {
          const warning = warningById.get(id);
          if (warning) return [{ draft: warning.draft, anchors: [warning.warning.anchor] }];
          const question = byCandidate.get(id);
          return question?.draft ? [{ draft: question.draft, anchors: question.question.anchors }] : [];
        });
        // The warning shows in its group's code, so it goes to the first source whose lines are in
        // that group's files; lines elsewhere (callers, other groups' files) aren't on show there.
        let placed: { draft: Draft; anchor: Anchor } | undefined;
        for (const source of sources) {
          const own = new Set(source.draft.files.map((f) => f.file.path));
          const [anchor] = await resolveAll(source.anchors.filter((a) => own.has(a.path)));
          if (anchor) {
            placed = { draft: source.draft, anchor };
            break;
          }
        }
        if (!placed || !made.text.trim()) continue;
        const { anchor } = placed;
        const groupId = placed.draft.group.id;
        const count = perGroup.get(groupId) ?? 0;
        const id = `w-${hash(groupId, made.text)}`;
        if (count >= MAX_WARNINGS || codeWarnings.some((w) => w.id === id)) continue;
        perGroup.set(groupId, count + 1);
        codeWarnings.push({ id, groupId, anchor, text: made.text.trim() });
      }

      // What changed since the last round first: that's what the reviewer hasn't seen.
      const ordered = [...drafts.map((d) => d.group), ...kept.groups, ...proven];
      // A kept group may build on one of the last round that is gone or analysed anew under another id.
      const present = new Set(ordered.map((g) => g.id));
      const groups = needingYou(sectioned(ordered), unique).map((g, order) => ({
        ...g,
        order,
        dependsOn: g.dependsOn.filter((id) => present.has(id)),
      }));
      // The mismatches no decision covers, linked to their groups.
      const keptMismatches = new Set(edit.mismatches);
      const mismatches: Mismatch[] = map.bigPicture.mismatches.flatMap((m, i) => {
        if (!keptMismatches.has(`m${i + 1}`) || !m.text.trim()) return [];
        const groupIds = [...new Set(m.groupKeys.flatMap((key) => groupIdOfKey.get(key) ?? []))].filter((id) =>
          present.has(id)
        );
        return [{ kind: m.kind, text: m.text.trim(), groupIds }];
      });
      // With one group to go through, nothing spans groups.
      const reviewed = groups.filter((g) => g.triage.level !== "verified-harmless").length;
      const analysis: Analysis = {
        model: modelFor("investigate"),
        style,
        runtime: runtime.name,
        runs,
        warnings,
        groups,
        layers: {
          bigPicture: {
            explanation: map.bigPicture.explanation,
            mismatches,
            visuals: [
              ...input.screenshots,
              ...(unchanged && previous
                ? previous.layers.bigPicture.visuals.filter((v) => v.kind !== "screenshot")
                : buildDiagrams(map, groupIdOfKey)),
            ],
          },
          architecture: {
            explanation: reviewed > 1 ? edit.architectureExplanation.trim() : "",
            dependencyChanges: input.dependencyChanges,
          },
        },
        questions: unique,
        codeWarnings: [...codeWarnings, ...kept.warnings],
        feedbackChecks,
      };

      // 4 · Polish: the texts that break the style's rules are rewritten.
      const breaking = proseOf(analysis, budgets)
        .map((item, i) => ({ ...item, id: `t${i + 1}`, problems: styleProblems(item.get(), style, item.budget) }))
        .filter((item) => item.problems.length > 0);
      const texts = breaking.slice(0, MAX_POLISH);
      if (breaking.length > texts.length) {
        warnings.push(`${breaking.length - texts.length} text(s) break the writing style and weren't rewritten.`);
      }
      if (texts.length > 0) {
        progress(`Rewriting ${texts.length} text(s) that break the writing style…`);
        try {
          const polished = await call("polish", PolishOutputSchema, {
            system: system.polish,
            prompt: polishPrompt(texts.map((item) => ({ id: item.id, problems: item.problems, text: item.get() }))),
            explore: false,
          });
          const byId = new Map(polished.texts.map((t) => [t.id, t.text.trim()]));
          for (const item of texts) {
            const text = byId.get(item.id);
            if (text) item.set(text);
          }
        } catch (error) {
          options.signal?.throwIfAborted();
          warnings.push(`Couldn't rewrite the texts that break the writing style: ${(error as Error).message}`);
        }
      }

      progress(`Done: ${unique.length} question(s), ${dollars(spent())} in ${runs.length} run(s).`);
      return analysis;
    },
  };
}

/** A text of the analysis that a reviewer reads, to check and rewrite in place. */
interface Prose {
  get(): string;
  set(text: string): void;
  /** Its word budget, when it has one. */
  budget?: number;
}

/** Every longer text of the analysis a reviewer reads (titles and labels are short already). */
export function proseOf(analysis: Analysis, budgets?: Budgets): Prose[] {
  const field = <T extends object, K extends keyof T & string>(owner: T, key: K, budget?: number): Prose => ({
    get: () => String(owner[key] ?? ""),
    set: (text) => {
      (owner as Record<string, unknown>)[key] = text;
    },
    ...(budget !== undefined ? { budget } : {}),
  });
  const { bigPicture, architecture } = analysis.layers;
  return [
    field(bigPicture, "explanation", budgets?.explanation),
    ...(bigPicture.mismatches ?? []).map((m) => field(m, "text", budgets?.mismatch)),
    ...(bigPicture.visuals ?? []).flatMap((v) =>
      v.kind !== "screenshot" && v.caption ? [field(v, "caption", budgets?.caption)] : []
    ),
    field(architecture, "explanation", budgets?.structure),
    // Proven-harmless groups are described by the engine, in its own words.
    ...analysis.groups
      .filter((g) => g.triage.level !== "verified-harmless")
      .flatMap((g) => [field(g, "summary", budgets?.summary), field(g.triage, "reason", budgets?.reason)]),
    ...analysis.questions.flatMap((q) => [
      field(q, "context", budgets?.context),
      field(q, "question"),
      ...q.options.flatMap((o) => (o.description ? [field(o, "description", budgets?.option)] : [])),
    ]),
    ...(analysis.feedbackChecks ?? []).map((c) => field(c, "explanation", budgets?.feedback)),
    ...(analysis.codeWarnings ?? []).map((w) => field(w, "text", budgets?.warning)),
  ].filter((item) => item.get().trim() !== "");
}
