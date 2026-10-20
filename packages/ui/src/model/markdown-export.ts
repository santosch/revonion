import type { ReviewAnswers } from "@onion-review/schema";
import { findAnswer, isAnswered, layerStatus } from "./answers";
import { LAYER_INFO, LAYERS, type ReviewModel } from "./review-model";

/** The review as Markdown, ready to paste into a GitHub comment. */
export function answersToMarkdown(model: ReviewModel, answers: ReviewAnswers): string {
  const { pr, round } = model.bundle;
  const out: string[] = [`## onion-review · ${pr.owner}/${pr.repo}#${pr.number} · round ${round.number}`, ""];

  for (const layer of LAYERS) {
    const info = LAYER_INFO[layer];
    const status = layerStatus(answers, layer);
    const label =
      status?.state === "stopped" ? "⛔ stopped here" : status?.state === "done" ? "✅ done" : "not finished";
    out.push(`### ${info.number} · ${info.title} (${label})`);
    if (status?.note) out.push("", `> ${status.note.replaceAll("\n", "\n> ")}`);

    const answered = model.questionsByLayer[layer].filter((q) => isAnswered(findAnswer(answers, q.id)));
    if (answered.length === 0) out.push("", "_No answers._");
    for (const question of answered) {
      const answer = findAnswer(answers, question.id)!;
      const option = question.options.find((o) => o.id === answer.optionId);
      const where = question.anchors[0] ? ` (\`${question.anchors[0].path}:${question.anchors[0].startLine}\`)` : "";
      out.push("", `- **${question.title}**${where}`);
      if (option) out.push(`  → ${option.label}`);
      if (answer.comment) out.push(`  ${answer.comment.trim().replaceAll("\n", "\n  ")}`);
    }
    out.push("");
  }
  return out.join("\n").trimEnd() + "\n";
}
