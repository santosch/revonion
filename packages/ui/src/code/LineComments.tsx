import type { LineComment } from "@revonion/schema";
import { Pencil, Trash2 } from "lucide-react";
import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { bodyParts, lineLabel, suggestionBlock, type Side } from "../model/line-comments";
import { Button } from "../primitives/Button";
import { Markdown } from "../primitives/Markdown";
import { cx } from "../util";

// A comment on lines of code shows right under its last line, across the code column: what it
// says, and a suggestion as the lines it replaces and the lines it proposes.

/** Lines with keys for a list: their side and place. */
const keyed = (lines: string[], side: "old" | "new") => lines.map((text, at) => ({ key: `${side}:${at}`, text }));

/** A suggestion as a small diff: the commented lines out, the proposed lines in. */
function Suggestion({ original, code }: { original: string[] | undefined; code: string }) {
  const proposed = code === "" ? [] : code.split("\n");
  const row = "rv:block rv:px-3 rv:whitespace-pre";
  return (
    <figure className="rv:space-y-1">
      <figcaption className="rv:text-xs rv:text-muted">Suggested change</figcaption>
      <pre className="rv:overflow-x-auto rv:border-y rv:border-line rv:py-1 rv:font-mono rv:text-[12.5px] rv:leading-5">
        {keyed(original ?? [], "old").map(({ key, text }) => (
          <span key={key} className={cx(row, "rv:bg-del-soft")}>
            <span className="rv:mr-2 rv:text-del rv:select-none">−</span>
            {text || " "}
          </span>
        ))}
        {keyed(proposed, "new").map(({ key, text }) => (
          <span key={key} className={cx(row, "rv:bg-add-soft")}>
            <span className="rv:mr-2 rv:text-add rv:select-none">+</span>
            {text || " "}
          </span>
        ))}
      </pre>
    </figure>
  );
}

/** What a comment says: Markdown, with its suggestions shown as changes to `original`. */
export function CommentBody({ body, original }: { body: string; original: string[] | undefined }) {
  return bodyParts(body).map((part) =>
    part.kind === "text" ? (
      <Markdown key={part.at} className="rv:text-[13.5px] rv:leading-relaxed">
        {part.text}
      </Markdown>
    ) : (
      <Suggestion key={part.at} original={original} code={part.code} />
    )
  );
}

export function LineCommentView({
  comment,
  original,
  status,
  onEdit,
  onDelete,
}: {
  comment: LineComment;
  original: string[] | undefined;
  /** Where it is on GitHub. */
  status?: ReactNode;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <article
      className="rv:space-y-2"
      data-rv-mark="mine"
      data-rv-id={comment.id}
      data-rv-label={`Your comment: ${comment.body.slice(0, 120)}`}
    >
      <header className="rv:flex rv:items-center rv:gap-3 rv:text-xs rv:text-muted">
        <span className="rv:font-medium rv:text-fg">Your comment</span>
        <span>{lineLabel(comment.side, comment.startLine, comment.endLine)}</span>
        {status}
        <span className="rv:ml-auto rv:flex rv:gap-1">
          <button
            type="button"
            onClick={onEdit}
            aria-label="Edit comment"
            title="Edit"
            className="rv:rounded-md rv:p-1 rv:transition-colors rv:hover:bg-sunken rv:hover:text-fg"
          >
            <Pencil className="rv:size-3.5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label="Delete comment"
            title="Delete"
            className="rv:rounded-md rv:p-1 rv:transition-colors rv:hover:bg-needs-soft rv:hover:text-needs-text"
          >
            <Trash2 className="rv:size-3.5" aria-hidden />
          </button>
        </span>
      </header>
      <CommentBody body={comment.body} original={original} />
    </article>
  );
}

/**
 * Writing a comment on lines: Markdown, and on the new code a suggestion that starts out as the
 * selected lines. Ctrl+Enter saves, Escape cancels.
 */
export function LineCommentForm({
  side,
  startLine,
  endLine,
  original,
  body,
  editing,
  onChange,
  onSave,
  onCancel,
}: {
  side: Side;
  startLine: number;
  endLine: number;
  original: string[] | undefined;
  body: string;
  /** Changing a saved comment rather than writing a new one. */
  editing: boolean;
  onChange: (body: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);

  const suggest = () => {
    const element = field.current;
    const block = suggestionBlock((original ?? []).join("\n"));
    const at = element?.selectionStart ?? body.length;
    const before = body.slice(0, at);
    const next = `${before}${before && !before.endsWith("\n") ? "\n" : ""}${block}\n${body.slice(at)}`;
    onChange(next);
    requestAnimationFrame(() => {
      element?.focus();
      // Put the cursor on the first suggested line, ready to change it.
      const cursor = next.indexOf("\n", before.length + 1) + 1;
      element?.setSelectionRange(cursor, cursor);
    });
  };

  const save = () => {
    if (body.trim()) onSave();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      save();
    } else if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    }
  };

  return (
    <form
      data-own-keys
      className="rv:space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className="rv:flex rv:items-center rv:gap-3 rv:text-xs rv:text-muted">
        <span className="rv:font-medium rv:text-fg">{editing ? "Edit comment" : "New comment"}</span>
        <span>{lineLabel(side, startLine, endLine)}</span>
        {side === "new" && original && (
          <button
            type="button"
            onClick={suggest}
            className="rv:ml-auto rv:rounded-md rv:px-2 rv:py-1 rv:text-accent rv:transition-colors rv:hover:bg-accent-soft"
          >
            Suggest a change
          </button>
        )}
      </div>
      <textarea
        ref={field}
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- the form opens because the reviewer asked to write
        autoFocus
        rows={3}
        value={body}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Markdown. Ctrl+Enter saves, Escape cancels."
        className="rv:block rv:w-full rv:resize-y rv:rounded-lg rv:border rv:border-line-strong rv:bg-surface rv:px-3 rv:py-2 rv:font-sans rv:text-[13.5px] rv:leading-relaxed rv:transition-colors rv:placeholder:text-subtle rv:focus:border-accent rv:focus:outline-none"
      />
      <div className="rv:flex rv:items-center rv:justify-end rv:gap-2">
        <Button variant="quiet" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" size="sm" type="submit" disabled={!body.trim()} shortcut="Ctrl+Enter">
          {editing ? "Save" : "Comment"}
        </Button>
      </div>
    </form>
  );
}
