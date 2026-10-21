import type { LayerId } from "@onion-review/schema";
import { useState } from "react";
import { Button } from "../primitives/Button";

/**
 * Stopping the review at a layer: the onion says that if this layer doesn't hold, the deeper ones
 * aren't worth reviewing yet. The note says what has to change first.
 */
export function StopForm({
  layer,
  onStop,
  onCancel,
}: {
  layer: LayerId;
  onStop: (layer: LayerId, note: string) => void;
  onCancel: () => void;
}) {
  const [note, setNote] = useState("");
  return (
    <form
      className="or:space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        onStop(layer, note.trim());
      }}
    >
      <label className="or:block or:space-y-1.5">
        <span className="or:text-sm or:font-medium">What has to change before the review continues?</span>
        <textarea
          rows={3}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          className="or:block or:w-full or:rounded-lg or:border or:border-line or:bg-surface or:px-3 or:py-2 or:text-sm or:focus:border-accent or:focus:outline-none"
        />
      </label>
      <div className="or:flex or:gap-2">
        <Button type="submit" variant="danger">
          Stop the review here
        </Button>
        <Button variant="quiet" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
