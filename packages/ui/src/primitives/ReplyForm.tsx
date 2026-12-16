import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "./Button";
import { Collapsible } from "./Collapsible";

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

/**
 * A text of the reviewer's that can change where it shows (a review's text, a comment): the text,
 * and while it's edited, the form in its place, each sliding open as the other shuts. The edit
 * starts from an icon action of the caller's (a pen at the top right).
 */
export function EditableText({
  editing,
  text,
  onSave,
  onClose,
  placeholder,
  className,
  children,
}: {
  editing: boolean;
  /** The text the form starts with. */
  text: string;
  onSave: (text: string) => Promise<void> | void;
  onClose: () => void;
  placeholder: string;
  /** Spacing, inside the moving parts. */
  className?: string;
  /** The text as it shows; empty, nothing shows while it isn't edited. */
  children?: ReactNode;
}) {
  return (
    <>
      <Collapsible open={!editing && Boolean(children)} className={className}>
        {children}
      </Collapsible>
      <Collapsible open={editing} className={className}>
        <ReplyForm
          initial={text}
          label="Save"
          placeholder={placeholder}
          onSend={async (body) => onSave(body)}
          onClose={onClose}
        />
      </Collapsible>
    </>
  );
}
