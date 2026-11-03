import type { Warning } from "@onion-review/schema";
import { EyeOff, MessageSquare, TriangleAlert } from "lucide-react";
import type { WarningState } from "../model/answers";
import { Button } from "../primitives/Button";
import { Markdown } from "../primitives/Markdown";
import { lineLabel } from "../model/line-comments";

// A warning shows under its lines like a comment: what the AI noticed there, needing no decision.
// The reviewer can dismiss it, or write a comment from it (which then goes out with the review).

interface Props {
  warning: Warning;
  state: WarningState;
  /** Writing a comment from it; not offered where its lines aren't on show. */
  onComment?: (() => void) | undefined;
  onDismiss: () => void;
  onReopen: () => void;
}

export function WarningView({ warning, state, onComment, onDismiss, onReopen }: Props) {
  const { side, startLine, endLine } = warning.anchor;
  if (state !== "open") {
    const Icon = state === "dismissed" ? EyeOff : MessageSquare;
    return (
      <p className="or:flex or:min-w-0 or:items-center or:gap-2 or:text-xs or:text-muted">
        <Icon className="or:size-3.5 or:shrink-0" aria-hidden />
        <span className="or:shrink-0">{state === "dismissed" ? "Dismissed:" : "You commented on this warning:"}</span>
        <span className="or:min-w-0 or:truncate">{warning.text.replace(/[`*_]/g, "")}</span>
        {state === "dismissed" && (
          <button
            type="button"
            onClick={onReopen}
            className="or:shrink-0 or:text-accent or:underline-offset-2 or:hover:underline"
          >
            Undo
          </button>
        )}
      </p>
    );
  }
  return (
    <article className="or:space-y-2" aria-label="Warning">
      <header className="or:flex or:items-center or:gap-2 or:text-xs or:text-muted">
        <TriangleAlert className="or:size-3.5 or:text-routine-text" aria-hidden />
        <span className="or:font-medium or:text-routine-text">Warning</span>
        <span>{lineLabel(side, startLine, endLine)}</span>
      </header>
      <Markdown className="or:text-[13.5px] or:leading-relaxed">{warning.text}</Markdown>
      <div className="or:flex or:gap-2">
        {onComment && (
          <Button size="sm" onClick={onComment}>
            Comment…
          </Button>
        )}
        <Button size="sm" variant="quiet" onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
    </article>
  );
}
