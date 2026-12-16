import type { GitHubPost, ReviewVerdict } from "@revonion/schema";
import { MessageSquare, Pencil } from "lucide-react";
import { useState } from "react";
import { GitHubTag } from "../code/GitHubThread";
import { IconAction } from "../primitives/IconAction";
import { EditableText, ReplyForm } from "../primitives/ReplyForm";
import { Button } from "../primitives/Button";
import { Card, CardBody, CardItem } from "../primitives/Card";
import { Comment } from "../primitives/Comment";
import { LongText } from "../primitives/LongText";
import { Markdown } from "../primitives/Markdown";
import { SectionTitle } from "../primitives/Typography";
import type { GitHubStatus } from "../state/useGitHubReview";

// What was said on the PR as a whole, as on GitHub's conversation tab: people's and bots'
// comments, and the reviews submitted with their verdict, each its own card; one's own text can
// change in place. Long texts (bots'
// reports, mostly) start cut short. A comment from here goes on the PR at once; it isn't part of
// the pending review.

const VERDICT: Record<ReviewVerdict, { label: string; tone: "approve" | "needs" | "muted" }> = {
  APPROVED: { label: "Approved", tone: "approve" },
  CHANGES_REQUESTED: { label: "Changes requested", tone: "needs" },
  COMMENTED: { label: "Reviewed", tone: "muted" },
  DISMISSED: { label: "Dismissed", tone: "muted" },
};

function Post({ post, github }: { post: GitHubPost; github: GitHubStatus }) {
  const verdict = post.verdict ? VERDICT[post.verdict] : undefined;
  const [editing, setEditing] = useState(false);
  // One's own text can change, where the host can; a review once GitHub knows its id.
  const editable = post.mine && github.canEdit[post.kind] && post.id !== post.url;
  const what = post.kind === "review" ? "review's text" : "comment";
  return (
    <Comment
      author={post.author}
      name={post.mine ? "You" : post.author.login}
      at={post.createdAt}
      url={post.url}
      tags={
        <>
          {post.author.bot && <GitHubTag>Bot</GitHubTag>}
          {verdict && <GitHubTag tone={verdict.tone}>{verdict.label}</GitHubTag>}
        </>
      }
      actions={
        editable &&
        !editing && (
          <IconAction
            label={post.body.trim() ? `Edit your ${what}` : `Add a text to your review`}
            onClick={() => setEditing(true)}
            reveal
          >
            <Pencil className="rv:size-3.5" aria-hidden />
          </IconAction>
        )
      }
    >
      <EditableText
        editing={editing}
        text={post.body}
        placeholder={`Your ${what} on GitHub. Ctrl+Enter saves.`}
        onSave={(body) => github.editPost(post.kind, post.id, body)}
        onClose={() => setEditing(false)}
      >
        {post.body.trim() && (
          <LongText>
            <Markdown from="others" className="rv:text-[13.5px] rv:leading-relaxed">
              {post.body}
            </Markdown>
          </LongText>
        )}
      </EditableText>
    </Comment>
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
  const omitted = github.review?.conversationOmitted ?? 0;
  return (
    <section className="rv:space-y-3">
      <SectionTitle>
        On GitHub {posts.length > 0 && <span className="rv:font-normal rv:text-muted">{posts.length}</span>}
      </SectionTitle>
      {github.review === null ? (
        <p className="rv:text-[13px] rv:text-muted">{github.error ?? "Reading the PR's conversation…"}</p>
      ) : posts.length === 0 ? (
        <p className="rv:text-[13px] rv:text-muted">Nobody has commented on the PR as a whole yet.</p>
      ) : (
        <>
          {omitted > 0 && (
            <p className="rv:text-[13px] rv:text-muted">
              {omitted} older {omitted === 1 ? "entry is" : "entries are"} only on GitHub.
            </p>
          )}
          {/* Each comment its own card, as on GitHub: separate comments, not one conversation. */}
          <ol aria-label="The PR's conversation on GitHub" className="rv:space-y-3">
            {posts.map((post) => (
              <li key={post.id}>
                <Card>
                  <CardItem as="div">
                    <CardBody>
                      <Post post={post} github={github} />
                    </CardBody>
                  </CardItem>
                </Card>
              </li>
            ))}
          </ol>
        </>
      )}
      {github.canCommentOnPr && github.review !== null && <CommentOnPr github={github} />}
    </section>
  );
}
