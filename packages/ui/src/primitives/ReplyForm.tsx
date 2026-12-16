import { AnimatePresence, motion } from "motion/react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "./Button";
import { EASE } from "./motion";
import { cx } from "../util";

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
  inPlace = false,
}: {
  onSend: (body: string) => Promise<void>;
  onClose: () => void;
  placeholder?: string;
  label?: string;
  /** The text it starts with, when it changes one. */
  initial?: string;
  /**
   * In place of the text it changes: sized to its words and set so they stay where the text's were
   * (its border and padding outside them), the caret at their end.
   */
  inPlace?: boolean;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  // In place, the caret goes after the words, where one goes on writing.
  useLayoutEffect(() => {
    const element = field.current;
    if (!inPlace || !element) return;
    element.focus();
    element.setSelectionRange(element.value.length, element.value.length);
  }, [inPlace]);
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
        autoFocus={!inPlace}
        rows={inPlace ? undefined : 2}
        ref={field}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label={label}
        className={cx(
          "rv:block rv:w-full rv:resize-y rv:rounded-lg rv:border rv:border-line-strong rv:bg-surface rv:px-3 rv:py-2 rv:font-sans rv:text-[13.5px] rv:leading-relaxed rv:transition-colors rv:placeholder:text-subtle rv:focus:border-accent rv:focus:outline-none",
          inPlace &&
            "rv:-mx-[13px] rv:-mt-[5px] rv:field-sizing-content rv:max-h-[60vh] rv:min-h-[calc(1lh+18px)] rv:w-[calc(100%+26px)]"
        )}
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

/** The text turning into its field and back: a quick fade, in place. */
const SWAP = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: { ...EASE, duration: 0.12 },
} as const;

/**
 * A text of the reviewer's that can change where it shows (a review's text, a comment). Edited,
 * the text turns into its field where it stands: the field's words sit where the text's were, Save
 * and Cancel fade in under them, and the height follows smoothly. The edit starts from an icon
 * action of the caller's (a pen at the top right).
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
  /** Spacing, inside what changes height. */
  className?: string;
  /** The text as it shows; empty, nothing shows while it isn't edited. */
  children?: ReactNode;
}) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | "auto">("auto");
  useLayoutEffect(() => {
    const element = inner.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setHeight(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const shown = editing || Boolean(children);
  return (
    <motion.div initial={false} animate={{ height }} transition={EASE} className="rv:-mt-[9px] rv:overflow-y-clip">
      {/* Reaching 9 px higher than it shows, so the field's border above its words isn't clipped. */}
      <div ref={inner} className="rv:pt-[9px]">
        <div className={shown ? className : undefined}>
          <AnimatePresence initial={false} mode="wait">
            {editing ? (
              <motion.div key="field" {...SWAP}>
                <ReplyForm
                  initial={text}
                  label="Save"
                  placeholder={placeholder}
                  onSend={async (body) => onSave(body)}
                  onClose={onClose}
                  inPlace
                />
              </motion.div>
            ) : (
              children && (
                <motion.div key="text" {...SWAP}>
                  {children}
                </motion.div>
              )
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.div>
  );
}
