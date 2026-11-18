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
      className="rv:space-y-3"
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
      <label className="rv:block rv:space-y-1.5">
        <span className="rv:text-sm rv:font-medium">What has to change before the review continues? (optional)</span>
        <textarea
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the form opens because the reviewer asked to stop
          autoFocus
          rows={3}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          className="rv:block rv:w-full rv:rounded-lg rv:border rv:border-line-strong rv:bg-surface rv:px-3 rv:py-2 rv:text-sm rv:transition-colors rv:focus:border-accent rv:focus:outline-none"
        />
      </label>
      <div className="rv:flex rv:gap-2">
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
