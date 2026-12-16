import type { ReactNode } from "react";
import { ago, when } from "../time";
import { Avatar } from "./Avatar";

/**
 * The one comment of the review, wherever one shows (a conversation at its lines, the PR's
 * conversation, the description, the comments that go to the author, your own at their lines):
 * who wrote it, small labels (bot, pending, a verdict), when (a link to it on GitHub), where it
 * belongs or leads (a decision, lines), its actions at the right (edits show on hover), then its
 * text, under the name.
 */
export function Comment({
  author,
  name,
  tags,
  at,
  url,
  context,
  actions,
  children,
  ...data
}: {
  /** Whose avatar shows; without one, a blank of its size keeps the text in line. */
  author?: { login: string; avatarUrl: string } | null | undefined;
  /** The name shown: the login, or "You". */
  name: string;
  tags?: ReactNode;
  /** When it was written, and where it is on GitHub. */
  at?: string | undefined;
  url?: string | undefined;
  context?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
} & { [key: `data-${string}`]: string | undefined }) {
  const time = at && (
    <span data-rv-tip={when(at)} className="rv:shrink-0">
      {ago(at)}
    </span>
  );
  return (
    <article className="rv:group/item rv:space-y-1.5" {...data}>
      <header className="rv:flex rv:min-w-0 rv:flex-wrap rv:items-center rv:gap-x-2 rv:gap-y-1 rv:text-xs rv:text-muted">
        {author ? <Avatar who={author} size={18} /> : <span className="rv:size-[18px] rv:shrink-0" aria-hidden />}
        <span className="rv:font-medium rv:text-fg">{name}</span>
        {tags}
        {time &&
          (url ? (
            <a href={url} target="_blank" rel="noreferrer" className="rv:hover:text-fg rv:hover:underline">
              {time}
            </a>
          ) : (
            time
          ))}
        {context}
        {actions && <span className="rv:ml-auto rv:flex rv:items-center rv:gap-1">{actions}</span>}
      </header>
      <div className="rv:pl-[26px]">{children}</div>
    </article>
  );
}
