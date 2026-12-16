import type { Warning } from "@revonion/schema";
import { EyeOff, MessageSquare, TriangleAlert, Undo2 } from "lucide-react";
import { useReview } from "../state/context";
import { useWarningState } from "./warnings";
import { Button } from "../primitives/Button";
import { IconAction } from "../primitives/IconAction";
import { Markdown } from "../primitives/Markdown";
import { lineLabel } from "../model/line-comments";

// A warning shows under its lines like a comment: what the AI noticed there, needing no decision.
// The reviewer can dismiss it, or write a comment from it (which then goes out with the review).

interface Props {
  warning: Warning;
  /** Writing a comment from it; not offered where its lines aren't on show. */
  onComment?: (() => void) | undefined;
  /** Where its lines aren't on show: opening its whole file, to comment there. */
  onOpenFile?: (() => void) | undefined;
}

/** A warning of the review, with what the reviewer did with it (its own part of the review's state). */
export function WarningView({ warning, onComment, onOpenFile }: Props) {
  const state = useWarningState(warning);
  const respond = useReview((s) => s.respondToWarning);
  const onDismiss = () => respond(warning.id, { state: "dismissed" });
  const onReopen = () => respond(warning.id, null);
  const { side, startLine, endLine } = warning.anchor;
  if (state !== "open") {
    const Icon = state === "dismissed" ? EyeOff : MessageSquare;
    return (
      <p className="rv:flex rv:min-w-0 rv:items-center rv:gap-2 rv:text-xs rv:text-muted">
        <Icon className="rv:size-3.5 rv:shrink-0" aria-hidden />
        <span className="rv:shrink-0">{state === "dismissed" ? "Dismissed:" : "You commented on this warning:"}</span>
        <span className="rv:min-w-0 rv:truncate">{warning.text.replace(/[`*_]/g, "")}</span>
        {state === "dismissed" && (
          <IconAction label="Undo: open it again" onClick={onReopen}>
            <Undo2 className="rv:size-3.5" aria-hidden />
          </IconAction>
        )}
      </p>
    );
  }
  return (
    <article
      className="rv:space-y-2"
      aria-label="Warning"
      data-rv-mark="warning"
      data-rv-id={warning.id}
      data-rv-label={warning.text}
    >
      <header className="rv:flex rv:items-center rv:gap-2 rv:text-xs rv:text-muted">
        <TriangleAlert className="rv:size-3.5 rv:text-routine-text" aria-hidden />
        <span className="rv:font-medium rv:text-routine-text">Warning</span>
        <span>{lineLabel(side, startLine, endLine)}</span>
      </header>
      <Markdown className="rv:text-[13.5px] rv:leading-relaxed">{warning.text}</Markdown>
      <div className="rv:flex rv:gap-2">
        {onComment && (
          <Button size="sm" onClick={onComment}>
            Comment…
          </Button>
        )}
        {!onComment && onOpenFile && (
          <Button
            size="sm"
            onClick={onOpenFile}
            data-rv-tip="Its lines are outside the shown code: this opens the whole file, to comment there"
          >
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
