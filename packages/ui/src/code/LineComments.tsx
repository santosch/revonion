import type { LineComment } from "@onion-review/schema";
import { Pencil, Trash2 } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";
import { bodyParts, suggestionBlock, type Side } from "../model/line-comments";
import { Button } from "../primitives/Button";
import { Markdown } from "../primitives/Markdown";
import { cx } from "../util";

// A comment on lines of code shows right under its last line, across the code column: what it
// says, and a suggestion as the lines it replaces and the lines it proposes.

const lineLabel = (side: Side, start: number, end: number) =>
  `${side === "old" ? "Old code, " : ""}${start === end ? `line ${start}` : `lines ${start}–${end}`}`;

/** Lines with keys for a list: their side and place. */
const keyed = (lines: string[], side: "old" | "new") => lines.map((text, at) => ({ key: `${side}:${at}`, text }));

/** A suggestion as a small diff: the commented lines out, the proposed lines in. */
function Suggestion({ original, code }: { original: string[] | undefined; code: string }) {
  const proposed = code === "" ? [] : code.split("\n");
  const row = "or:block or:px-3 or:whitespace-pre";
  return (
    <figure className="or:space-y-1">
      <figcaption className="or:text-xs or:text-muted">Suggested change</figcaption>
      <pre className="or:overflow-x-auto or:border-y or:border-line or:py-1 or:font-mono or:text-[12.5px] or:leading-5">
        {keyed(original ?? [], "old").map(({ key, text }) => (
          <span key={key} className={cx(row, "or:bg-del-soft")}>
            <span className="or:mr-2 or:text-del or:select-none">−</span>
            {text || " "}
          </span>
        ))}
        {keyed(proposed, "new").map(({ key, text }) => (
          <span key={key} className={cx(row, "or:bg-add-soft")}>
            <span className="or:mr-2 or:text-add or:select-none">+</span>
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
      <Markdown key={part.at} className="or:text-[13.5px] or:leading-relaxed">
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
  onEdit,
  onDelete,
}: {
  comment: LineComment;
  original: string[] | undefined;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <article className="or:space-y-2">
      <header className="or:flex or:items-center or:gap-3 or:text-xs or:text-muted">
        <span className="or:font-medium or:text-fg">Your comment</span>
        <span>{lineLabel(comment.side, comment.startLine, comment.endLine)}</span>
        <span className="or:ml-auto or:flex or:gap-1">
          <button
            type="button"
            onClick={onEdit}
            aria-label="Edit comment"
            title="Edit"
            className="or:rounded-md or:p-1 or:transition-colors or:hover:bg-sunken or:hover:text-fg"
          >
            <Pencil className="or:size-3.5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label="Delete comment"
            title="Delete"
            className="or:rounded-md or:p-1 or:transition-colors or:hover:bg-needs-soft or:hover:text-needs-text"
          >
            <Trash2 className="or:size-3.5" aria-hidden />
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
      className="or:space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className="or:flex or:items-center or:gap-3 or:text-xs or:text-muted">
        <span className="or:font-medium or:text-fg">{editing ? "Edit comment" : "New comment"}</span>
        <span>{lineLabel(side, startLine, endLine)}</span>
        {side === "new" && original && (
          <button
            type="button"
            onClick={suggest}
            className="or:ml-auto or:rounded-md or:px-2 or:py-1 or:text-accent or:transition-colors or:hover:bg-accent-soft"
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
        className="or:block or:w-full or:resize-y or:rounded-lg or:border or:border-line-strong or:bg-surface or:px-3 or:py-2 or:font-sans or:text-[13.5px] or:leading-relaxed or:transition-colors or:placeholder:text-subtle or:focus:border-accent or:focus:outline-none"
      />
      <div className="or:flex or:items-center or:justify-end or:gap-2">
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
