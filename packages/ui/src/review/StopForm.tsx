import { useState } from "react";
import { Button } from "../primitives/Button";

/**
 * Stopping the review: if what you see doesn't hold, the rest isn't worth reviewing yet. The note
 * says what has to change first.
 */
export function StopForm({ onStop, onCancel }: { onStop: (note: string) => void; onCancel: () => void }) {
  const [note, setNote] = useState("");
  return (
    <form
      // Ctrl+Enter submits here; it must not reach the review's "next".
      data-own-keys
      className="or:space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        onStop(note.trim());
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          onStop(note.trim());
        } else if (event.key === "Escape") {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <label className="or:block or:space-y-1.5">
        <span className="or:text-sm or:font-medium">What has to change before the review continues? (optional)</span>
        <textarea
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the form opens because the reviewer asked to stop
          autoFocus
          rows={3}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          className="or:block or:w-full or:rounded-lg or:border or:border-line-strong or:bg-surface or:px-3 or:py-2 or:text-sm or:transition-colors or:focus:border-accent or:focus:outline-none"
        />
      </label>
      <div className="or:flex or:gap-2">
        <Button type="submit" variant="danger" shortcut="Ctrl+Enter">
          Stop the review here
        </Button>
        <Button variant="quiet" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
