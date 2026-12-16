import type {
  CommentDraft,
  GitHubComment,
  GitHubPost,
  GitHubReview,
  GitHubThread,
  LinesAt,
  PostedComment,
  ReviewAnswers,
  ReviewEvent,
  ReviewVerdict,
  SentComment,
} from "@revonion/schema";
import { findAnswer, putLineComment, removeLineComment } from "./answers";
import { newCommentId } from "./line-comments";
import { buildReviewDraft, onLinesText, quotedText, stoppedText, type ReviewComment } from "./output";
import { walkedGroups } from "./path";
import { groupFiles, type ReviewModel } from "./review-model";

// The review lives on GitHub as it's written. Every comment (on lines, or a decision's) goes into
// the reviewer's pending review at once; changing or deleting it here changes it there. What
// happens on GitHub comes back: a comment edited or deleted there changes here too, and comments
// the reviewer wrote there for this review join it. The answers keep what went where
// (`answers.github`), so each change is one step: send, edit or delete one comment.

/** How the host reaches the PR's review on GitHub, for the commit the review covered. */
export interface GitHubReviewSync {
  load(): Promise<GitHubReview>;
  comment(draft: CommentDraft): Promise<PostedComment>;
  editComment(commentId: string, body: string): Promise<void>;
  deleteComment(commentId: string): Promise<void>;
  reply(threadId: string, body: string): Promise<GitHubComment>;
  resolve(threadId: string, resolved: boolean): Promise<void>;
  /** Submits the review; its page, and its id where the host has it (to edit its text later). */
  submit(event: ReviewEvent, body: string): Promise<{ url: string; id?: string }>;
  /** Changes the text of a review submitted before. Without it, submitted text stays as it went. */
  editReview?(reviewId: string, body: string): Promise<void>;
  /**
   * Comments on the PR as a whole, in its conversation: public at once, not part of the pending
   * review. Without it, the conversation can be read but not answered.
   */
  commentOnPr?(body: string): Promise<GitHubPost>;
  /** Changes the text of a comment on the PR as a whole. Without it, it stays as it went. */
  editPrComment?(commentId: string, body: string): Promise<void>;
}

/** A comment of the review on its way to GitHub. */
export interface Outgoing {
  /** "line:<id>" or "decision:<question id>", as `SentComment.key`. */
  key: string;
  comment: ReviewComment;
  /** Where in the code it is (path, side, lines); empty for a comment on the PR as a whole. */
  place: string;
  /** The comment for GitHub; null when it isn't about code. */
  draft: CommentDraft | null;
  /** The review's text for it, quoted code and all. */
  text: string;
  /**
   * What the reviewer said: the answer and their words, or a comment's text. `SentComment.sent`
   * compares against it, so a comment on GitHub changes when the reviewer changes something,
   * never because Revonion words its comments differently.
   */
  said: string;
}

const keyOf = (comment: ReviewComment) =>
  comment.questionId ? `decision:${comment.questionId}` : `line:${comment.id}`;

const placeOf = (path: string, at: LinesAt) => `${path}:${at.side}:${at.startLine}-${at.endLine}`;

/** Every comment the review has for the author, as it goes to GitHub. */
export function outgoing(model: ReviewModel, answers: ReviewAnswers): Outgoing[] {
  return buildReviewDraft(model, answers).comments.map((comment) => {
    const { quote } = comment;
    const text = quotedText(comment);
    const answer = comment.questionId ? findAnswer(answers, comment.questionId) : undefined;
    return {
      key: keyOf(comment),
      comment,
      text,
      said: answer ? `${answer.optionId ?? ""}\n${answer.comment?.trim() ?? ""}` : comment.body,
      place: quote ? placeOf(quote.path, quote) : "",
      draft: quote
        ? {
            path: quote.path,
            side: quote.side,
            startLine: quote.startLine,
            endLine: quote.endLine,
            inDiff: quote.inDiff,
            body: onLinesText(comment),
            fileBody: text,
          }
        : null,
    };
  });
}

/** Whether a sent comment is still on GitHub as far as the review knows. */
export const isLive = (record: SentComment) => Boolean(record.commentId) && !record.deleted;

/** The one thing to do next to bring GitHub in line with the review. */
export type SyncStep =
  | { kind: "send"; item: Outgoing }
  /** A comment on GitHub is changed where it is, never replaced: its conversation stays. */
  | { kind: "edit"; item: Outgoing; record: SentComment }
  | { kind: "delete"; record: SentComment }
  /** Nothing on GitHub to change: the review's record of it changes. */
  | { kind: "into-text"; item: Outgoing }
  | { kind: "forget"; record: SentComment };

/** Steps that only change the review's records. */
export const isLocal = (step: SyncStep): step is Extract<SyncStep, { kind: "into-text" | "forget" }> =>
  step.kind === "into-text" || step.kind === "forget";

export function nextStep(model: ReviewModel, answers: ReviewAnswers): SyncStep | null {
  const items = outgoing(model, answers);
  const records = answers.github.comments;
  for (const item of items) {
    const record = records.find((r) => r.key === item.key);
    if (record?.sent === item.said && record.place === item.place) continue;
    const live = record && isLive(record);
    if (!item.draft) return live ? { kind: "delete", record } : { kind: "into-text", item };
    return live ? { kind: "edit", item, record } : { kind: "send", item };
  }
  const gone = records.find((r) => !items.some((item) => item.key === r.key));
  if (gone) return isLive(gone) ? { kind: "delete", record: gone } : { kind: "forget", record: gone };
  return null;
}

const withRecords = (answers: ReviewAnswers, comments: SentComment[]): ReviewAnswers => ({
  ...answers,
  github: { ...answers.github, comments },
});

/** Records an item (and drops what it replaces): sent to GitHub, or put into the review's text. */
export function recordSent(answers: ReviewAnswers, item: Outgoing, posted: PostedComment): ReviewAnswers {
  const record: SentComment =
    posted.placement === "none"
      ? { key: item.key, placement: "body", place: item.place, sent: item.said, body: item.text }
      : {
          key: item.key,
          placement: posted.placement,
          commentId: posted.commentId,
          threadId: posted.threadId,
          url: posted.url,
          place: item.place,
          sent: item.said,
          body: posted.placement === "line" ? item.draft!.body : item.draft!.fileBody,
        };
  return withRecords(answers, [...answers.github.comments.filter((r) => r.key !== item.key), record]);
}

/** The text an edit sends: what the comment says where it is. */
export const editedBody = (item: Outgoing, record: SentComment) =>
  record.placement === "line" ? item.draft!.body : item.draft!.fileBody;

export function recordEdited(answers: ReviewAnswers, item: Outgoing, record: SentComment): ReviewAnswers {
  const edited = { ...record, place: item.place, sent: item.said, body: editedBody(item, record) };
  return withRecords(
    answers,
    answers.github.comments.map((r) => (r.key === record.key ? edited : r))
  );
}

export function recordGone(answers: ReviewAnswers, key: string): ReviewAnswers {
  return withRecords(
    answers,
    answers.github.comments.filter((r) => r.key !== key)
  );
}

/** Applies a local step. */
export function applyLocal(answers: ReviewAnswers, step: Extract<SyncStep, { kind: "into-text" | "forget" }>) {
  return step.kind === "into-text"
    ? recordSent(answers, step.item, { placement: "none" })
    : recordGone(answers, step.record.key);
}

const firstLine = (text: string) => text.trim().split("\n")[0]!.trim();

const sameLines = (a: LinesAt, b: CommentDraft) =>
  a.side === b.side && a.startLine === b.startLine && a.endLine === b.endLine;

/**
 * Takes in what changed on GitHub: comments of the review edited or deleted there, comments
 * already there for points of the review (they're linked, not sent again), and comments the
 * reviewer wrote there on lines of the reviewed code, which join the review. Returns `answers`
 * itself when nothing changed.
 */
export function adoptRemote(model: ReviewModel, answers: ReviewAnswers, remote: GitHubReview): ReviewAnswers {
  const found = new Map<string, { comment: GitHubComment; thread: GitHubThread }>();
  for (const thread of remote.threads)
    for (const comment of thread.comments) found.set(comment.id, { comment, thread });

  let next = answers;
  let changed = false;
  /** Records whose `sent` follows the review's text once everything is taken in. */
  const resync = new Set<string>();

  // Edited or deleted on GitHub.
  const records = answers.github.comments.flatMap((record): SentComment[] => {
    if (!isLive(record)) return [record];
    const there = found.get(record.commentId!);
    const lineComment = record.key.startsWith("line:") ? record.key.slice(5) : null;
    if (!there) {
      changed = true;
      if (lineComment) {
        next = removeLineComment(next, lineComment);
        return [];
      }
      return [{ ...record, deleted: true }];
    }
    if (there.comment.body === record.body) return [record];
    changed = true;
    // A comment on lines says the same there and here; on its file it starts with the quoted code.
    const local = lineComment ? next.lineComments.find((c) => c.id === lineComment) : undefined;
    if (local) {
      const quoted =
        record.placement === "file" && record.body.endsWith(local.body) ? record.body.slice(0, -local.body.length) : "";
      const body =
        quoted && there.comment.body.startsWith(quoted) ? there.comment.body.slice(quoted.length) : there.comment.body;
      next = putLineComment(next, { ...local, body: body.trim() });
      resync.add(record.key);
    }
    return [{ ...record, body: there.comment.body }];
  });

  const linked = new Set(records.flatMap((r) => (r.commentId ? [r.commentId] : [])));
  const firstOf = (thread: GitHubThread) => thread.comments[0];

  // Points of the review already on GitHub: the reviewer's own comment at the same place, with the same start.
  for (const item of outgoing(model, next)) {
    if (!item.draft || records.some((r) => r.key === item.key)) continue;
    const draft = item.draft;
    for (const thread of remote.threads) {
      const first = firstOf(thread);
      if (!first?.mine || linked.has(first.id) || thread.path !== draft.path) continue;
      const placement =
        thread.at === "file"
          ? firstLine(first.body) === firstLine(draft.fileBody)
            ? "file"
            : null
          : thread.at && sameLines(thread.at, draft) && firstLine(first.body) === firstLine(draft.body)
            ? "line"
            : null;
      if (!placement) continue;
      linked.add(first.id);
      changed = true;
      records.push({
        key: item.key,
        placement,
        commentId: first.id,
        threadId: thread.id,
        url: first.url,
        place: item.place,
        sent: item.said,
        body: first.body,
      });
      break;
    }
  }

  // Comments the reviewer started on GitHub, still pending, on lines of the reviewed code.
  for (const thread of remote.threads) {
    const first = firstOf(thread);
    const at = thread.at;
    if (!first?.mine || !first.pending || linked.has(first.id) || !at || at === "file") continue;
    const id = newCommentId();
    next = putLineComment(next, { id, path: thread.path, ...at, body: first.body, createdAt: first.createdAt });
    records.push({
      key: `line:${id}`,
      placement: "line",
      commentId: first.id,
      threadId: thread.id,
      url: first.url,
      place: placeOf(thread.path, at),
      sent: "",
      body: first.body,
    });
    resync.add(`line:${id}`);
    changed = true;
  }

  if (!changed) return answers;
  const said = new Map(outgoing(model, withRecords(next, records)).map((item) => [item.key, item.said]));
  return withRecords(
    next,
    records.map((r) => (resync.has(r.key) ? { ...r, sent: said.get(r.key) ?? r.sent } : r))
  );
}

const PART_BREAK = "\n\n---\n\n";

/**
 * The review's own text: the reviewer's words on the PR as a whole, the stop, and the comments
 * GitHub had no place for in the PR's files. A part goes out once: not again after a submitted
 * review held it.
 */
export function reviewText(model: ReviewModel, answers: ReviewAnswers): string {
  const draft = buildReviewDraft(model, answers);
  const inText = new Set(answers.github.comments.filter((r) => r.placement === "body").map((r) => r.key));
  const sent = new Set(answers.github.submitted.flatMap((s) => s.body.split(PART_BREAK)));
  const parts = [
    draft.stopped ? stoppedText(draft.stopped) : "",
    ...outgoing(model, answers)
      .filter((item) => inText.has(item.key))
      .map((item) => item.text),
  ].filter((part) => part && !sent.has(part));
  // The reviewer's words are cleared once submitted, so whatever is there now is new.
  const summary = answers.summary?.trim();
  return [...(summary ? [summary] : []), ...parts].join(PART_BREAK);
}

/** After submitting: the review as submitted, and the reviewer's words on the PR as a whole cleared. */
export function recordSubmitted(
  answers: ReviewAnswers,
  submitted: { url: string; event: ReviewEvent; body: string },
  now: Date
): ReviewAnswers {
  const next: ReviewAnswers = {
    ...answers,
    github: { ...answers.github, submitted: [...answers.github.submitted, { ...submitted, at: now.toISOString() }] },
  };
  delete next.summary;
  return next;
}

/**
 * The conversations to show at their lines: all but those started by a comment of this review
 * (that comment shows as the review's own, with the conversation's replies under it).
 */
export function otherThreads(answers: ReviewAnswers, remote: GitHubReview | null): GitHubThread[] {
  if (!remote) return [];
  const own = new Set(answers.github.comments.flatMap((r) => (isLive(r) && r.threadId ? [r.threadId] : [])));
  return remote.threads.filter((t) => !own.has(t.id));
}

/** Whether lines are among a hunk's lines (changed or around them) on their side. */
const inHunk = (at: LinesAt, hunk: { oldStart: number; oldLines: number; newStart: number; newLines: number }) => {
  const [start, count] = at.side === "old" ? [hunk.oldStart, hunk.oldLines] : [hunk.newStart, hunk.newLines];
  return count > 0 && at.endLine >= start && at.endLine < start + count;
};

/**
 * The conversations on GitHub that no code on show carries, for one group's page: on one of its
 * files, but on the file as a whole, on lines that changed since, or on lines no hunk shows. Each
 * goes to the first group (in reading order, of those walked) with its file, so it shows once.
 */
export function threadsOffCode(model: ReviewModel, threads: GitHubThread[], groupId: string): GitHubThread[] {
  return threads.filter((thread) => homeOf(model, thread.path)?.id === groupId && !atShownLines(model, thread));
}

/** The first group walked (in reading order) with this file. */
export const homeOf = (model: ReviewModel, path: string) =>
  walkedGroups(model).find((g) => groupFiles(model, g).some(({ file }) => file.path === path));

/** Whether a conversation shows at its lines: in a hunk of its file, on a walked group's page. */
export function atShownLines(model: ReviewModel, thread: GitHubThread): boolean {
  const at = thread.at;
  if (at === null || at === "file" || !homeOf(model, thread.path)) return false;
  const file = model.bundle.files.find((f) => f.path === thread.path);
  return Boolean(file?.hunks.some((hunk) => inHunk(at, hunk)));
}

/** The conversations that don't show at lines of the code the review walks through. */
export function threadsNotAtCode(model: ReviewModel, threads: GitHubThread[]): GitHubThread[] {
  return threads.filter((thread) => !atShownLines(model, thread));
}

/** The conversation a comment of this review started, if it is on GitHub. */
export function threadOf(answers: ReviewAnswers, remote: GitHubReview | null, key: string): GitHubThread | undefined {
  const record = answers.github.comments.find((r) => r.key === key);
  return record && isLive(record) ? remote?.threads.find((t) => t.id === record.threadId) : undefined;
}

/** What waits in the PR's conversation, for the sidebar: how much was said, and who wants changes. */
export function conversationSummary(posts: GitHubPost[]): string[] {
  if (posts.length === 0) return [];
  // Each reviewer's newest verdict counts.
  const verdicts = new Map<string, ReviewVerdict>();
  for (const post of posts)
    if (post.verdict && post.verdict !== "COMMENTED") verdicts.set(post.author.login, post.verdict);
  const changes = [...verdicts.values()].filter((v) => v === "CHANGES_REQUESTED").length;
  return [`${posts.length} on GitHub`, ...(changes > 0 ? ["changes requested"] : [])];
}
