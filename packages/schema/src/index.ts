import { z } from "zod";
import { ReviewAnswers } from "./answers.ts";
import { ReviewBundle } from "./bundle.ts";

export * from "./common.ts";
export * from "./bundle.ts";
export * from "./answers.ts";
export * from "./api.ts";
export * from "./formatting.ts";
export * from "./hunk-lines.ts";
export * from "./moves.ts";

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

function parseWith<T>(schema: z.ZodType<T>, data: unknown): ParseResult<T> {
  const result = schema.safeParse(data);
  return result.success ? { ok: true, value: result.data } : { ok: false, error: z.prettifyError(result.error) };
}

/**
 * Validates the structure and the references between parts of a bundle
 * (hunks ↔ groups, questions ↔ groups/evidence/feedback checks).
 */
export function parseBundle(data: unknown): ParseResult<ReviewBundle> {
  const parsed = parseWith(ReviewBundle, data);
  if (!parsed.ok) return parsed;
  const problems = findReferenceProblems(parsed.value);
  return problems.length === 0 ? parsed : { ok: false, error: problems.join("\n") };
}

export function parseAnswers(data: unknown): ParseResult<ReviewAnswers> {
  return parseWith(ReviewAnswers, data);
}

export function findReferenceProblems(bundle: ReviewBundle): string[] {
  const problems: string[] = [];
  const hunkIds = new Set(bundle.files.flatMap((f) => f.hunks.map((h) => h.id)));
  const groupIds = new Set(bundle.groups.map((g) => g.id));
  const filePaths = new Set(bundle.files.map((f) => f.path));
  const evidenceIds = new Set(bundle.evidence.map((e) => e.id));
  const feedbackIds = new Set(bundle.feedbackChecks.map((c) => c.id));

  const owner = new Map<string, string>();
  for (const group of bundle.groups) {
    for (const hunkId of group.hunkIds) {
      if (!hunkIds.has(hunkId)) problems.push(`group ${group.id}: unknown hunk ${hunkId}`);
      const other = owner.get(hunkId);
      if (other) problems.push(`hunk ${hunkId} is in groups ${other} and ${group.id}`);
      owner.set(hunkId, group.id);
    }
    for (const path of group.paths) {
      if (!filePaths.has(path)) problems.push(`group ${group.id}: unknown file ${path}`);
    }
    for (const dep of group.dependsOn) {
      if (!groupIds.has(dep)) problems.push(`group ${group.id}: depends on unknown group ${dep}`);
    }
  }
  for (const hunkId of hunkIds) {
    if (!owner.has(hunkId)) problems.push(`hunk ${hunkId} belongs to no group`);
  }
  for (const mismatch of bundle.layers.bigPicture.mismatches) {
    for (const id of mismatch.groupIds) {
      if (!groupIds.has(id)) problems.push(`a mismatch names unknown group ${id}`);
    }
  }

  const questionIds = new Set<string>();
  for (const q of bundle.questions) {
    if (questionIds.has(q.id)) problems.push(`duplicate question id ${q.id}`);
    questionIds.add(q.id);
    if (q.groupId && !groupIds.has(q.groupId)) {
      problems.push(`question ${q.id}: unknown group ${q.groupId}`);
    }
    if (q.kind === "evidence") {
      for (const id of q.evidenceIds) {
        if (!evidenceIds.has(id)) problems.push(`question ${q.id}: unknown evidence ${id}`);
      }
    }
    if (q.kind === "feedback" && !feedbackIds.has(q.feedbackCheckId)) {
      problems.push(`question ${q.id}: unknown feedback check ${q.feedbackCheckId}`);
    }
  }

  for (const warning of bundle.warnings) {
    if (!groupIds.has(warning.groupId)) problems.push(`warning ${warning.id}: unknown group ${warning.groupId}`);
    if (!filePaths.has(warning.anchor.path))
      problems.push(`warning ${warning.id}: unknown file ${warning.anchor.path}`);
  }

  for (const visual of bundle.layers.bigPicture.visuals) {
    if (visual.kind === "screenshot") continue;
    const nodes = visual.kind === "flow-diagram" ? visual.nodes : visual.participants;
    const links = visual.kind === "flow-diagram" ? visual.edges : visual.messages;
    const nodeIds = new Set(nodes.map((n) => n.id));
    for (const node of nodes) {
      if (node.groupId && !groupIds.has(node.groupId)) {
        problems.push(`diagram ${visual.id}: node ${node.id} points to unknown group ${node.groupId}`);
      }
    }
    for (const link of links) {
      for (const end of [link.from, link.to]) {
        if (!nodeIds.has(end)) problems.push(`diagram ${visual.id}: link to unknown node ${end}`);
      }
    }
  }

  return problems;
}

/** JSON Schema of the bundle, for consumers outside TypeScript. */
export function bundleJsonSchema() {
  return z.toJSONSchema(ReviewBundle, { io: "input" });
}
