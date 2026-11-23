import type { GitHubPost, ReviewVerdict } from "@revonion/schema";
import { MessageSquare } from "lucide-react";
import { useState } from "react";
import { GitHubTag, ReplyForm } from "../code/GitHubThread";
import { Avatar } from "../primitives/Avatar";
import { Button } from "../primitives/Button";
import { Markdown } from "../primitives/Markdown";
import { SectionTitle } from "../primitives/Typography";
import type { GitHubStatus } from "../state/useGitHubReview";
import { ago, when } from "../time";
import { cx } from "../util";

// What was said on the PR as a whole, as on GitHub's conversation tab: people's and bots'
// comments, and the reviews submitted with their verdict. Long texts (bots' reports, mostly) fold
// to a few lines. A comment from here goes on the PR at once; it isn't part of the pending review.

const VERDICT: Record<ReviewVerdict, { label: string; tone: "approve" | "needs" | "muted" }> = {
  APPROVED: { label: "Approved", tone: "approve" },
  CHANGES_REQUESTED: { label: "Changes requested", tone: "needs" },
  COMMENTED: { label: "Reviewed", tone: "muted" },
  DISMISSED: { label: "Dismissed", tone: "muted" },
};

/** Texts longer than this fold until opened. */
const FOLD_CHARS = 700;
const FOLD_LINES = 12;

const isLong = (body: string) => body.length > FOLD_CHARS || body.split("\n").length > FOLD_LINES;

function Post({ post }: { post: GitHubPost }) {
  const [open, setOpen] = useState(false);
  const long = isLong(post.body);
  const verdict = post.verdict ? VERDICT[post.verdict] : undefined;
  return (
    <article data-rv-id={post.id} className="rv:space-y-1.5">
      <header className="rv:flex rv:flex-wrap rv:items-center rv:gap-2 rv:text-xs rv:text-muted">
        <Avatar who={post.author} size={18} />
        <span className="rv:font-medium rv:text-fg">{post.mine ? "You" : post.author.login}</span>
        {post.author.bot && <GitHubTag>Bot</GitHubTag>}
        {verdict && <GitHubTag tone={verdict.tone}>{verdict.label}</GitHubTag>}
        <a href={post.url} target="_blank" rel="noreferrer" title={when(post.createdAt)} className="rv:hover:underline">
          {ago(post.createdAt)}
        </a>
      </header>
      {post.body.trim() && (
        <div className="rv:pl-[26px]">
          <div className={cx("rv:relative", long && !open && "rv:max-h-36 rv:overflow-hidden")}>
            <Markdown from="others" className="rv:text-[13.5px] rv:leading-relaxed">
              {post.body}
            </Markdown>
            {long && !open && (
              <div className="rv:pointer-events-none rv:absolute rv:inset-x-0 rv:bottom-0 rv:h-12 rv:bg-linear-to-t rv:from-canvas rv:to-transparent" />
            )}
          </div>
          {long && (
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
              className="rv:mt-1 rv:text-xs rv:text-accent rv:transition-colors rv:hover:underline"
            >
              {open ? "Show less" : "Show all"}
            </button>
          )}
        </div>
      )}
    </article>
  );
}

/** Commenting on the PR as a whole, behind a button. */
function CommentOnPr({ github }: { github: GitHubStatus }) {
  const [writing, setWriting] = useState(false);
  if (!writing) {
    return (
      <Button size="sm" onClick={() => setWriting(true)} icon={<MessageSquare className="rv:size-3.5" aria-hidden />}>
        Comment on the PR…
      </Button>
    );
  }
  return (
    <ReplyForm
      onSend={github.commentOnPr}
      onClose={() => setWriting(false)}
      placeholder="Comment on the PR. It's public at once, not part of your pending review. Ctrl+Enter sends."
      label="Comment"
    />
  );
}

/** The PR's conversation on GitHub, under its description. */
export function PrConversation({ github }: { github: GitHubStatus }) {
  if (!github.available) return null;
  const posts = github.review?.conversation ?? [];
  return (
    <section className="rv:space-y-4">
      <SectionTitle>
        On GitHub {posts.length > 0 && <span className="rv:font-normal rv:text-muted">{posts.length}</span>}
      </SectionTitle>
      {github.review === null ? (
        <p className="rv:text-[13px] rv:text-muted">{github.error ?? "Reading the PR's conversation…"}</p>
      ) : posts.length === 0 ? (
        <p className="rv:text-[13px] rv:text-muted">Nobody has commented on the PR as a whole yet.</p>
      ) : (
        <div className="rv:space-y-5">
          {(github.review.conversationOmitted ?? 0) > 0 && (
            <p className="rv:text-[13px] rv:text-muted">
              {github.review.conversationOmitted} older{" "}
              {github.review.conversationOmitted === 1 ? "entry is" : "entries are"} only on GitHub.
            </p>
          )}
          {posts.map((post) => (
            <Post key={post.id} post={post} />
          ))}
        </div>
      )}
      {github.canCommentOnPr && github.review !== null && <CommentOnPr github={github} />}
    </section>
  );
}
