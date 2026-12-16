import type { GitHubComment, GitHubThread } from "@revonion/schema";
import { Check, ChevronRight, ExternalLink, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState, type KeyboardEvent } from "react";
import { Avatar } from "../primitives/Avatar";
import { FileName } from "./CodeBlock";
import { CardBody, CardHeader, CardItem, CardList } from "../primitives/Card";
import { Comment } from "../primitives/Comment";
import { Button } from "../primitives/Button";
import { Collapsible } from "../primitives/Collapsible";
import { Markdown } from "../primitives/Markdown";
import { EASE } from "../primitives/motion";
import { useReview } from "../state/context";
import type { GitHubStatus } from "../state/useGitHubReview";
import { cx, plural } from "../util";

// A conversation on GitHub shows under its lines like the review's own comments: who said what,
// a reply (part of the reviewer's pending review), and resolving it. A resolved one folds away.

/** A small label for where a comment stands on GitHub. */
export function GitHubTag({ children, tone = "muted" }: { children: string; tone?: "muted" | "needs" | "approve" }) {
  return (
    <span
      className={cx(
        "rv:rounded rv:px-1.5 rv:py-px rv:text-[11px] rv:font-medium",
        tone === "needs"
          ? "rv:bg-needs-soft rv:text-needs-text"
          : tone === "approve"
            ? "rv:bg-approve-soft rv:text-approve-text"
            : "rv:bg-sunken rv:text-muted"
      )}
    >
      {children}
    </span>
  );
}

function CommentView({ comment, onDelete }: { comment: GitHubComment; onDelete?: (() => void) | undefined }) {
  return (
    <Comment
      author={comment.author}
      name={comment.mine ? "You" : comment.author.login}
      at={comment.createdAt}
      url={comment.url}
      tags={comment.pending && <GitHubTag>Pending</GitHubTag>}
      actions={
        onDelete && (
          <button
            type="button"
            onClick={onDelete}
            aria-label="Delete reply"
            data-rv-tip="Delete"
            className="rv:rounded-md rv:p-1 rv:transition-colors rv:hover:bg-needs-soft rv:hover:text-needs-text"
          >
            <Trash2 className="rv:size-3.5" aria-hidden />
          </button>
        )
      }
    >
      <Markdown from="others" className="rv:text-[13.5px] rv:leading-relaxed">
        {comment.body}
      </Markdown>
    </Comment>
  );
}

/**
 * Writing a reply (or another answer on GitHub, or new text for one): Ctrl+Enter sends, Escape
 * closes while nothing is written (or changed).
 */
export function ReplyForm({
  onSend,
  onClose,
  placeholder = "Reply. It goes into your pending review. Ctrl+Enter sends.",
  label = "Reply",
  initial = "",
}: {
  onSend: (body: string) => Promise<void>;
  onClose: () => void;
  placeholder?: string;
  label?: string;
  /** The text it starts with, when it changes one. */
  initial?: string;
}) {
  const [body, setBody] = useState(initial);
  const changed = body.trim() !== initial.trim();
  const [state, setState] = useState<{ sending: boolean; error?: string }>({ sending: false });
  const send = () => {
    if (!body.trim() || state.sending) return;
    if (!changed) {
      onClose();
      return;
    }
    setState({ sending: true });
    onSend(body.trim()).then(onClose, (error: unknown) =>
      setState({ sending: false, error: (error as Error).message })
    );
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      send();
    } else if (event.key === "Escape" && (!body.trim() || !changed)) {
      event.preventDefault();
      onClose();
    }
  };
  return (
    <form
      data-own-keys
      className="rv:space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <textarea
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- the form opens because the reviewer asked to reply
        autoFocus
        rows={2}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label={label}
        className="rv:block rv:w-full rv:resize-y rv:rounded-lg rv:border rv:border-line-strong rv:bg-surface rv:px-3 rv:py-2 rv:font-sans rv:text-[13.5px] rv:leading-relaxed rv:transition-colors rv:placeholder:text-subtle rv:focus:border-accent rv:focus:outline-none"
      />
      <div className="rv:flex rv:items-center rv:justify-end rv:gap-2">
        {state.error && <span className="rv:mr-auto rv:text-xs rv:text-needs-text">{state.error}</span>}
        <Button variant="quiet" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="primary"
          size="sm"
          type="submit"
          disabled={!body.trim() || state.sending}
          shortcut="Ctrl+Enter"
        >
          {label}
        </Button>
      </div>
    </form>
  );
}

/** Reply and resolve, under a conversation. */
function ThreadActions({ thread, github }: { thread: GitHubThread; github: GitHubStatus }) {
  const [replying, setReplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (replying) {
    return <ReplyForm onSend={(body) => github.reply(thread.id, body)} onClose={() => setReplying(false)} />;
  }
  const resolve = () => {
    setError(null);
    github.resolve(thread.id, !thread.resolved).catch((reason: unknown) => setError((reason as Error).message));
  };
  return (
    <div className="rv:flex rv:items-center rv:gap-2">
      {thread.canReply && (
        <Button size="sm" onClick={() => setReplying(true)}>
          Reply…
        </Button>
      )}
      {thread.canResolve && (
        <Button size="sm" variant="quiet" onClick={resolve} icon={<Check className="rv:size-3.5" aria-hidden />}>
          {thread.resolved ? "Unresolve" : "Resolve"}
        </Button>
      )}
      {error && <span className="rv:text-xs rv:text-needs-text">{error}</span>}
    </div>
  );
}

/** Comments of a conversation, each deletable while it's the reviewer's own and still pending. */
function Comments({
  thread,
  comments,
  github,
}: {
  thread: GitHubThread;
  comments: GitHubComment[];
  github: GitHubStatus;
}) {
  const [error, setError] = useState<string | null>(null);
  const remove = (comment: GitHubComment) => {
    setError(null);
    github.deleteReply(thread.id, comment.id).catch((reason: unknown) => setError((reason as Error).message));
  };
  // A hairline between the comments, so where one ends and the next starts is plain.
  return (
    <>
      <div className="rv:divide-y rv:divide-line">
        {comments.map((comment) => (
          <div key={comment.id} className="rv:py-3.5 rv:first:pt-0 rv:last:pb-0">
            <CommentView
              comment={comment}
              onDelete={comment.mine && comment.pending ? () => remove(comment) : undefined}
            />
          </div>
        ))}
      </div>
      {error && <p className="rv:text-xs rv:text-needs-text">Couldn't delete the reply: {error}</p>}
    </>
  );
}

const threadMark = (first: GitHubComment, resolved: boolean) => ({
  "data-rv-mark": "thread",
  "data-rv-id": first.id,
  "data-rv-label": `${first.author.login}: ${first.body.replace(/\s+/g, " ").slice(0, 120)}`,
  "data-rv-who": first.author.login,
  "data-rv-avatar": first.author.avatarUrl,
  ...(resolved ? { "data-rv-resolved": "" } : {}),
});
/**
 * A conversation on GitHub at its lines. A resolved one folds into one line until it's opened: the
 * same line folds it again, its chevron turned, and the conversation slides open and shut.
 */
export function GitHubThreadView({ thread }: { thread: GitHubThread }) {
  const github = useReview((s) => s.github);
  const [open, setOpen] = useState(!thread.resolved);
  const first = thread.comments[0];
  if (!first) return null;
  const header = thread.resolved || thread.outdated;
  return (
    <section aria-label={`Conversation started by ${first.author.login}`} {...threadMark(first, thread.resolved)}>
      {header && (
        <div className="rv:flex rv:min-w-0 rv:items-center rv:gap-2 rv:text-xs rv:text-muted">
          {thread.resolved && (
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
              className="rv:flex rv:min-w-0 rv:flex-1 rv:items-center rv:gap-2 rv:text-left rv:transition-colors rv:hover:text-fg"
            >
              <ChevronRight
                className={cx("rv:size-3.5 rv:shrink-0 rv:transition-transform", open && "rv:rotate-90")}
                aria-hidden
              />
              <span className="rv:shrink-0">Resolved conversation</span>
              <AnimatePresence initial={false}>
                {!open && (
                  <motion.span
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={EASE}
                    className="rv:flex rv:min-w-0 rv:items-center rv:gap-2"
                  >
                    <Avatar who={first.author} size={16} />
                    <span className="rv:min-w-0 rv:truncate">{first.body.replace(/\s+/g, " ").slice(0, 160)}</span>
                    <span className="rv:shrink-0">· {plural(thread.comments.length, "comment")}</span>
                  </motion.span>
                )}
              </AnimatePresence>
            </button>
          )}
          {thread.outdated && <GitHubTag>Outdated</GitHubTag>}
        </div>
      )}
      <Collapsible open={open} className={cx("rv:space-y-3", header && "rv:pt-3")}>
        <Comments thread={thread} comments={thread.comments} github={github} />
        <ThreadActions thread={thread} github={github} />
      </Collapsible>
    </section>
  );
}

/** The replies to one of the review's own comments, from its conversation on GitHub. */
export function GitHubReplies({ thread }: { thread: GitHubThread }) {
  const github = useReview((s) => s.github);
  const replies = thread.comments.slice(1);
  return (
    <div className="rv:space-y-3 rv:border-t rv:border-line rv:pt-3.5">
      <Comments thread={thread} comments={replies} github={github} />
      <ThreadActions thread={thread} github={github} />
    </div>
  );
}

/** Where one of the review's own comments is on GitHub, as a link, or that it's on its way. */
export function OnGitHub({
  url,
  pending,
  placement,
  sending,
}: {
  url: string | undefined;
  pending: boolean;
  placement: "line" | "file" | "body" | undefined;
  sending: boolean;
}) {
  if (placement === "body") return <GitHubTag>In the review's text</GitHubTag>;
  if (!url) return sending ? <GitHubTag>Sending…</GitHubTag> : null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="rv:inline-flex rv:items-center rv:gap-1 rv:text-xs rv:text-muted rv:transition-colors rv:hover:text-accent"
      data-rv-tip={
        placement === "file" ? "On GitHub, on the file: its lines changed since the reviewed commit" : "On GitHub"
      }
    >
      {pending ? "Pending on GitHub" : "On GitHub"}
      {placement === "file" && " (on the file)"}
      <ExternalLink className="rv:size-3" aria-hidden />
    </a>
  );
}

/**
 * Conversations that no code on show carries, as the entries of a card (a fold): each with its file
 * as the header, then the conversation.
 */
export function ThreadCards({ threads }: { threads: GitHubThread[] }) {
  return (
    <CardList>
      {threads.map((thread) => (
        <CardItem key={thread.id}>
          <CardHeader>
            <FileName path={thread.path} />
            {thread.at === "file" && <GitHubTag>On the file</GitHubTag>}
          </CardHeader>
          <CardBody>
            <GitHubThreadView thread={thread} />
          </CardBody>
        </CardItem>
      ))}
    </CardList>
  );
}
