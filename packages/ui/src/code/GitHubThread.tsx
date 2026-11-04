import type { GitHubComment, GitHubThread } from "@revonion/schema";
import { Check, ChevronRight, ExternalLink, Trash2 } from "lucide-react";
import { useState, type KeyboardEvent } from "react";
import { Avatar } from "../primitives/Avatar";
import { Button } from "../primitives/Button";
import { Markdown } from "../primitives/Markdown";
import type { GitHubStatus } from "../state/useGitHubReview";
import { ago, when } from "../time";
import { cx, plural } from "../util";

// A conversation on GitHub shows under its lines like the review's own comments: who said what,
// a reply (part of the reviewer's pending review), and resolving it. A resolved one folds away.

/** A small label for where a comment stands on GitHub. */
export function GitHubTag({ children, tone = "muted" }: { children: string; tone?: "muted" | "needs" }) {
  return (
    <span
      className={cx(
        "or:rounded or:px-1.5 or:py-px or:text-[11px] or:font-medium",
        tone === "needs" ? "or:bg-needs-soft or:text-needs-text" : "or:bg-sunken or:text-muted"
      )}
    >
      {children}
    </span>
  );
}

function CommentView({ comment, onDelete }: { comment: GitHubComment; onDelete?: (() => void) | undefined }) {
  return (
    <article className="or:space-y-1.5">
      <header className="or:flex or:items-center or:gap-2 or:text-xs or:text-muted">
        <Avatar who={comment.author} size={18} />
        <span className="or:font-medium or:text-fg">{comment.mine ? "You" : comment.author.login}</span>
        <a
          href={comment.url}
          target="_blank"
          rel="noreferrer"
          title={when(comment.createdAt)}
          className="or:hover:underline"
        >
          {ago(comment.createdAt)}
        </a>
        {comment.pending && <GitHubTag>Pending</GitHubTag>}
        {onDelete && (
          <button
            type="button"
            onClick={onDelete}
            aria-label="Delete reply"
            title="Delete"
            className="or:ml-auto or:rounded-md or:p-1 or:transition-colors or:hover:bg-needs-soft or:hover:text-needs-text"
          >
            <Trash2 className="or:size-3.5" aria-hidden />
          </button>
        )}
      </header>
      <Markdown className="or:pl-[26px] or:text-[13.5px] or:leading-relaxed">{comment.body}</Markdown>
    </article>
  );
}

/** Writing a reply: Ctrl+Enter sends, Escape closes. */
function ReplyForm({ onSend, onClose }: { onSend: (body: string) => Promise<void>; onClose: () => void }) {
  const [body, setBody] = useState("");
  const [state, setState] = useState<{ sending: boolean; error?: string }>({ sending: false });
  const send = () => {
    if (!body.trim() || state.sending) return;
    setState({ sending: true });
    onSend(body.trim()).then(onClose, (error: unknown) =>
      setState({ sending: false, error: (error as Error).message })
    );
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      send();
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };
  return (
    <form
      data-own-keys
      className="or:space-y-2"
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
        placeholder="Reply. It goes into your pending review. Ctrl+Enter sends."
        className="or:block or:w-full or:resize-y or:rounded-lg or:border or:border-line-strong or:bg-surface or:px-3 or:py-2 or:font-sans or:text-[13.5px] or:leading-relaxed or:transition-colors or:placeholder:text-subtle or:focus:border-accent or:focus:outline-none"
      />
      <div className="or:flex or:items-center or:justify-end or:gap-2">
        {state.error && <span className="or:mr-auto or:text-xs or:text-needs-text">{state.error}</span>}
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
          Reply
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
    <div className="or:flex or:items-center or:gap-2">
      {thread.canReply && (
        <Button size="sm" onClick={() => setReplying(true)}>
          Reply…
        </Button>
      )}
      {thread.canResolve && (
        <Button size="sm" variant="quiet" onClick={resolve} icon={<Check className="or:size-3.5" aria-hidden />}>
          {thread.resolved ? "Unresolve" : "Resolve"}
        </Button>
      )}
      {error && <span className="or:text-xs or:text-needs-text">{error}</span>}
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
  return (
    <>
      {comments.map((comment) => (
        <CommentView
          key={comment.id}
          comment={comment}
          onDelete={comment.mine && comment.pending ? () => remove(comment) : undefined}
        />
      ))}
      {error && <p className="or:text-xs or:text-needs-text">Couldn't delete the reply: {error}</p>}
    </>
  );
}

/** A conversation on GitHub at its lines; a resolved one folds into one line until it's opened. */
export function GitHubThreadView({ thread, github }: { thread: GitHubThread; github: GitHubStatus }) {
  const [open, setOpen] = useState(!thread.resolved);
  const first = thread.comments[0];
  if (!first) return null;
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="or:flex or:w-full or:min-w-0 or:items-center or:gap-2 or:text-left or:text-xs or:text-muted or:transition-colors or:hover:text-fg"
      >
        <ChevronRight className="or:size-3.5 or:shrink-0" aria-hidden />
        <span className="or:shrink-0">Resolved conversation</span>
        <Avatar who={first.author} size={16} />
        <span className="or:min-w-0 or:truncate">{first.body.replace(/\s+/g, " ").slice(0, 160)}</span>
        <span className="or:shrink-0">· {plural(thread.comments.length, "comment")}</span>
      </button>
    );
  }
  return (
    <section className="or:space-y-3" aria-label={`Conversation started by ${first.author.login}`}>
      {(thread.resolved || thread.outdated) && (
        <p className="or:flex or:items-center or:gap-2 or:text-xs or:text-muted">
          {thread.resolved && (
            <button type="button" onClick={() => setOpen(false)} className="or:hover:text-fg">
              Resolved · fold
            </button>
          )}
          {thread.outdated && <GitHubTag>Outdated</GitHubTag>}
        </p>
      )}
      <Comments thread={thread} comments={thread.comments} github={github} />
      <ThreadActions thread={thread} github={github} />
    </section>
  );
}

/** The replies to one of the review's own comments, from its conversation on GitHub. */
export function GitHubReplies({ thread, github }: { thread: GitHubThread; github: GitHubStatus }) {
  const replies = thread.comments.slice(1);
  return (
    <div className="or:space-y-3 or:border-l-2 or:border-line or:pl-3">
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
      className="or:inline-flex or:items-center or:gap-1 or:text-xs or:text-muted or:transition-colors or:hover:text-accent"
      title={placement === "file" ? "On GitHub, on the file: its lines changed since the reviewed commit" : "On GitHub"}
    >
      {pending ? "Pending on GitHub" : "On GitHub"}
      {placement === "file" && " (on the file)"}
      <ExternalLink className="or:size-3" aria-hidden />
    </a>
  );
}
