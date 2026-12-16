import type {
  GitHubComment,
  GitHubPost,
  GitHubReview,
  GitHubThread,
  ReviewAnswers,
  ReviewEvent,
} from "@revonion/schema";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  adoptRemote,
  applyLocal,
  editedBody,
  isLocal,
  nextStep,
  recordEdited,
  recordGone,
  recordSent,
  recordSubmitted,
  reviewText,
  type GitHubReviewSync,
  type SyncStep,
} from "../model/github-sync";
import type { ReviewModel } from "../model/review-model";
import { dismissToast, toastError } from "../model/toasts";
import { NO_WRITES, stillOwn, submittedReview, withOwnWrites, type OwnWrites } from "../model/own-writes";
import { useWhileVisible } from "./useWhileVisible";

/** How long the review waits after a change before sending it (typing goes out once it pauses). */
const SETTLE_MS = 1000;
/** How long a step that failed waits before it's tried again (a change here tries it at once). */
const RETRY_MS = 30_000;

/** The review on GitHub, as the review shows it. */
export interface GitHubStatus {
  /** Whether the host reaches GitHub at all. */
  available: boolean;
  /** The PR's conversations and the reviewer's pending review; null until loaded. */
  review: GitHubReview | null;
  /** Something of the review hasn't reached GitHub yet. */
  sending: boolean;
  /** Why the last attempt failed, if it did. */
  error: string | null;
  reply: (threadId: string, body: string) => Promise<void>;
  resolve: (threadId: string, resolved: boolean) => Promise<void>;
  deleteReply: (threadId: string, commentId: string) => Promise<void>;
  /** Submits the review; resolves with its address on GitHub. */
  submit: (event: ReviewEvent) => Promise<string>;
  /** Whether the host can comment on the PR as a whole. */
  canCommentOnPr: boolean;
  /** Comments on the PR as a whole: public at once, not part of the pending review. */
  commentOnPr: (body: string) => Promise<void>;
  /** Which of the reviewer's own texts on the PR the host can change: a review's, a comment's. */
  canEdit: Record<GitHubPost["kind"], boolean>;
  /** Changes the text of the reviewer's submitted review or comment on the PR (by its id). */
  editPost: (kind: GitHubPost["kind"], id: string, body: string) => Promise<void>;
}

const describe = (step: SyncStep) => ("item" in step ? step.item.key : step.record.key);

/**
 * Keeps the review's comments in step with GitHub, one step at a time: it reads GitHub when the
 * review opens, when it's looked at again and every minute, takes in what changed there, then
 * sends what changed here. Nothing goes out before the saved answers are loaded.
 */
export function useGitHubReview({
  model,
  answers,
  update,
  ready,
  sync,
}: {
  model: ReviewModel;
  answers: ReviewAnswers;
  update: (change: (current: ReviewAnswers) => ReviewAnswers) => void;
  /** The saved answers are loaded. */
  ready: boolean;
  sync: GitHubReviewSync | undefined;
}): GitHubStatus {
  const [review, setReview] = useState<GitHubReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState<{ step: string; answers: ReviewAnswers } | null>(null);
  // A read that started before a write finished doesn't know about it: it's dropped.
  const writes = useRef(0);
  const reads = useRef(0);
  const wrote = useRef(false);
  // What was written here that GitHub's reads may not show yet (see own-writes.ts).
  const own = useRef<OwnWrites>(NO_WRITES);

  const load = () => {
    if (!sync) return;
    const read = ++reads.current;
    const since = writes.current;
    sync.load().then(
      (loaded) => {
        if (read !== reads.current || since !== writes.current) return;
        // What changed on GitHub joins the review: only from a fresh read, never from the copy
        // the review changes itself (a reply, a resolve), which lacks comments sent since.
        update((current) => adoptRemote(model, current, loaded));
        own.current = stillOwn(own.current, loaded);
        setReview(withOwnWrites(loaded, own.current));
        setError(null);
        dismissToast("github-load");
      },
      (reason: unknown) => {
        if (read !== reads.current) return;
        setError((reason as Error).message);
        toastError(reason, "GitHub can't be read", "github-load");
      }
    );
  };
  useWhileVisible(load, Boolean(sync));

  /** Runs a write to GitHub; reads that started before it are dropped. */
  const write = async <T>(run: () => Promise<T>): Promise<T> => {
    writes.current++;
    try {
      return await run();
    } finally {
      writes.current++;
    }
  };

  /** A write the reviewer asked for: what failed shows as a message, and the caller hears it too. */
  const act = async <T>(what: string, run: () => Promise<T>): Promise<T> => {
    try {
      return await write(run);
    } catch (reason) {
      toastError(reason, what);
      throw reason;
    }
  };

  const step = useMemo(
    () => (sync && review && ready ? nextStep(model, answers) : null),
    [sync, review, ready, model, answers]
  );
  const blocked = step && failed?.step === describe(step) && failed.answers === answers;

  useEffect(() => {
    if (!sync || !step || running || blocked) {
      // Everything went out: read GitHub again for what it made of it.
      if (sync && !step && !running && wrote.current) {
        wrote.current = false;
        load();
      }
      return;
    }
    if (isLocal(step)) {
      update((current) => applyLocal(current, step));
      return;
    }
    const timer = setTimeout(() => {
      setRunning(true);
      const done = (change: (current: ReviewAnswers) => ReviewAnswers) => {
        update(change);
        setFailed(null);
        setError(null);
        dismissToast("github-sync");
        wrote.current = true;
      };
      write(async () => {
        if (step.kind === "send") {
          const posted = await sync.comment(step.item.draft!);
          done((current) => recordSent(current, step.item, posted));
        } else if (step.kind === "edit") {
          await sync.editComment(step.record.commentId!, editedBody(step.item, step.record));
          done((current) => recordEdited(current, step.item, step.record));
        } else {
          await sync.deleteComment(step.record.commentId!);
          done((current) => recordGone(current, step.record.key));
        }
      })
        .catch((reason: unknown) => {
          setError((reason as Error).message);
          toastError(reason, "Your comments aren't reaching GitHub", "github-sync");
          setFailed({ step: describe(step), answers });
        })
        .finally(() => setRunning(false));
    }, SETTLE_MS);
    return () => clearTimeout(timer);
    // The step follows from these.
  }, [sync, review, ready, answers, running, blocked]);

  // A failed step is tried again after a while, or at once when the review changes.
  useEffect(() => {
    if (!failed) return;
    const timer = setTimeout(() => setFailed(null), RETRY_MS);
    return () => clearTimeout(timer);
  }, [failed]);

  /** Changes one conversation as GitHub now has it. */
  const changeThread = (threadId: string, change: (thread: GitHubThread) => GitHubThread) =>
    setReview((current) =>
      current ? { ...current, threads: current.threads.map((t) => (t.id === threadId ? change(t) : t)) } : current
    );

  /** Something written here: it shows at once, and until a read of GitHub has it. */
  const wroteHere = (change: (mine: OwnWrites) => OwnWrites) => {
    own.current = change(own.current);
    setReview((current) => (current ? withOwnWrites(current, own.current) : current));
  };

  const canEdit = useMemo(
    () => ({ review: typeof sync?.editReview === "function", comment: typeof sync?.editPrComment === "function" }),
    [sync]
  );

  const needSync = () => {
    if (!sync) throw new Error("GitHub isn't available here.");
    return sync;
  };

  return {
    available: Boolean(sync),
    review,
    sending: Boolean(step) || running,
    error,
    reply: async (threadId, body) => {
      const comment: GitHubComment = await act("Your reply didn't reach GitHub", () =>
        needSync().reply(threadId, body)
      );
      changeThread(threadId, (t) => ({ ...t, comments: [...t.comments, comment] }));
    },
    resolve: async (threadId, resolved) => {
      await act("The conversation's state didn't change on GitHub", () => needSync().resolve(threadId, resolved));
      changeThread(threadId, (t) => ({ ...t, resolved }));
    },
    deleteReply: async (threadId, commentId) => {
      await act("The comment wasn't deleted on GitHub", () => needSync().deleteComment(commentId));
      changeThread(threadId, (t) => ({ ...t, comments: t.comments.filter((c) => c.id !== commentId) }));
    },
    canCommentOnPr: typeof sync?.commentOnPr === "function",
    commentOnPr: async (body) => {
      const post = await act("Your comment didn't reach GitHub", () => {
        // Called on the host's object, which may be a class with its own state.
        const host = needSync();
        if (!host.commentOnPr) throw new Error("Commenting on the PR isn't available here.");
        return host.commentOnPr(body);
      });
      wroteHere((mine) => ({ ...mine, posts: [...mine.posts, post] }));
    },
    submit: async (event) => {
      const body = reviewText(model, answers);
      const submitted = await act("The review wasn't submitted", () => needSync().submit(event, body));
      const at = new Date();
      update((current) => recordSubmitted(current, { url: submitted.url, event, body }, at));
      if (review) {
        const comments = review.threads.flatMap((t) => t.comments).filter((c) => c.mine && c.pending).length;
        const { post, entry } = submittedReview({
          id: submitted.id,
          url: submitted.url,
          event,
          body,
          viewer: review.viewer,
          commit: model.bundle.pr.headSha,
          comments,
          at,
        });
        wroteHere((mine) => ({
          ...mine,
          posts: post ? [...mine.posts, post] : mine.posts,
          reviews: [...mine.reviews, entry],
        }));
      }
      load();
      return submitted.url;
    },
    canEdit,
    editPost: async (kind, id, body) => {
      await act("Your text didn't change on GitHub", () => {
        // Called on the host's object, which may be a class with its own state.
        const host = needSync();
        if (kind === "review" && host.editReview) return host.editReview(id, body);
        if (kind === "comment" && host.editPrComment) return host.editPrComment(id, body);
        throw new Error("Changing it isn't available here.");
      });
      wroteHere((mine) => ({ ...mine, edits: new Map(mine.edits).set(id, body) }));
    },
  };
}
