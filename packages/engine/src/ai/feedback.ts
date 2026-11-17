import type { Anchor, FeedbackCheck, Question } from "@revonion/schema";
import { parseHunks } from "../diff.ts";
import type { Git } from "../git.ts";
import type { ReviewThread } from "../github.ts";
import { isRepoPath, MAX_SNIPPET_LINES } from "./anchors.ts";
import type { ThreadBrief } from "./prompts.ts";
import type { FeedbackOutput } from "./schemas.ts";

// Feedback checks: for each open conversation written on an older commit of the PR, whether what
// it asked for was done. The model sees the conversation, the code back then and how the file
// changed since; it judges from the code. What isn't clearly addressed becomes a decision.

/** Conversations checked at most per review, the newest first. */
export const MAX_THREADS = 30;
/** Conversations per call. */
export const THREADS_PER_CALL = 8;
/** Lines of a file's changes shown per conversation at most. */
const MAX_SINCE_LINES = 400;

/** The conversations worth checking: open, and written on an older commit than the one reviewed. */
export function threadsToCheck(threads: ReviewThread[], headSha: string): ReviewThread[] {
  const createdAt = (t: ReviewThread) => t.comments[0]?.createdAt ?? "";
  return threads
    .filter((t) => !t.resolved && t.commit !== headSha && isRepoPath(t.path))
    .toSorted((a, b) => createdAt(b).localeCompare(createdAt(a)))
    .slice(0, MAX_THREADS);
}

const numbered = (lines: string[], start: number) =>
  lines.map((text, i) => `${String(start + i).padStart(5)}   ${text}`).join("\n");

/**
 * What the model gets about one conversation, and the code it was about back then; null when its
 * commit isn't in the checkout.
 */
export async function briefOf(
  git: Git,
  thread: ReviewThread,
  id: string,
  headSha: string
): Promise<{ brief: ThreadBrief; before: string | null } | null> {
  if (!(await git.hasCommit(thread.commit))) return null;
  // Lines on the new side are lines of the file at that commit.
  const then = thread.side === "new" ? await git.show(thread.commit, thread.path) : null;
  const before = then
    ?.split("\n")
    .slice(thread.startLine - 1, thread.endLine)
    .slice(0, MAX_SNIPPET_LINES);
  const now = await git.show(headSha, thread.path);
  let since: ThreadBrief["since"] = null;
  let omitted = 0;
  if (now !== null) {
    // The changes nearest the commented lines first, as many as fit, then in file order.
    const hunks = parseHunks(thread.path, await git.diffFile(thread.commit, headSha, thread.path));
    const near = hunks.toSorted(
      (a, b) => Math.abs(a.oldStart - thread.startLine) - Math.abs(b.oldStart - thread.startLine)
    );
    // The nearest change always goes in (a long one is cut short when shown).
    let room = MAX_SINCE_LINES;
    const shown = near.filter((h, index) => {
      const size = h.patch.split("\n").length;
      if (index > 0 && size > room) return false;
      room -= size;
      return true;
    });
    since = shown.toSorted((a, b) => a.oldStart - b.oldStart);
    omitted = hunks.length - shown.length;
  }
  const brief: ThreadBrief = {
    id,
    path: thread.path,
    at: `${thread.side === "old" ? "old " : ""}lines ${thread.startLine}-${thread.endLine} on commit ${thread.commit.slice(0, 7)}`,
    comments: thread.comments,
    before: before && before.length > 0 ? numbered(before, thread.startLine) : null,
    since,
    omitted,
  };
  return { brief, before: before && before.length > 0 ? before.join("\n") : null };
}

/** A conversation the model checked, in the bundle's shape, with where its code is now. */
export function feedbackCheck(
  thread: ReviewThread,
  id: string,
  check: FeedbackOutput["checks"][number],
  anchors: Anchor[],
  before: string | null
): FeedbackCheck {
  const [first] = thread.comments;
  return {
    id,
    thread: {
      url: thread.url,
      author: first?.author ?? "ghost",
      body: first?.body ?? "",
      createdAt: first?.createdAt ?? new Date(0).toISOString(),
      ...(before
        ? {
            before: {
              path: thread.path,
              startLine: thread.startLine,
              code: before,
              ref: "head" as const,
            },
          }
        : {}),
    },
    verdict: check.verdict,
    explanation: check.explanation.trim(),
    anchors,
  };
}

/** What a decision about earlier feedback says first; the check itself is shown with it. */
const VERDICT_CONTEXT: Record<FeedbackCheck["verdict"], string> = {
  "addressed": "The earlier comment is addressed.",
  "partially-addressed": "The earlier comment is only partly addressed.",
  "not-addressed": "The earlier comment is not addressed.",
  "addressed-differently": "The earlier comment is addressed in another way than asked.",
  "unclear": "The code doesn't show whether the earlier comment is addressed.",
};

/** For feedback that isn't clearly addressed, the decision: accept it as it is, or ask again. */
export function feedbackDecision(
  check: FeedbackCheck,
  output: FeedbackOutput["checks"][number],
  groupId: string | undefined
): Question | null {
  if (check.verdict === "addressed") return null;
  const askAgain = output.askAgain.trim() || "Ask again: the comment still applies";
  return {
    id: `q-${check.id}`,
    kind: "feedback",
    feedbackCheckId: check.id,
    layer: "details",
    ...(groupId ? { groupId } : {}),
    title: output.title.trim() || "Earlier feedback",
    context: VERDICT_CONTEXT[check.verdict],
    question: "Is the earlier comment addressed well enough?",
    options: [
      { id: "accept", label: "Accept it as it is", outcome: "fine", stopsReview: false, combines: [] },
      { id: "again", label: askAgain, outcome: "change", stopsReview: false, combines: [] },
    ],
    anchors: check.anchors,
    // Unaddressed feedback comes first among the details: the author was asked already.
    priority: check.verdict === "not-addressed" ? 80 : 60,
  };
}
