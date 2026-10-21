import { SHORTCUT_HELP } from "../model/shortcuts";
import { Dialog } from "../primitives/Dialog";
import { Kbd } from "../primitives/Kbd";
import { useReview } from "../state/context";

/** Every shortcut, opened with "?". */
export function ShortcutsDialog() {
  const { helpOpen, setHelpOpen } = useReview();
  return (
    <Dialog open={helpOpen} onClose={() => setHelpOpen(false)} title="Keyboard shortcuts">
      <dl className="or:grid or:grid-cols-[auto_1fr] or:items-center or:gap-x-6 or:gap-y-2.5 or:text-sm">
        {SHORTCUT_HELP.map((entry) => (
          <div key={entry.label} className="or:contents">
            <dt className="or:flex or:gap-1">
              {entry.keys.map((key) =>
                key === "…" ? (
                  <span key={key} className="or:text-subtle">
                    …
                  </span>
                ) : (
                  <Kbd key={key}>{key}</Kbd>
                )
              )}
            </dt>
            <dd className="or:text-muted">{entry.label}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
