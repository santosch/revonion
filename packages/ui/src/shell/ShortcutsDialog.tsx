import { SHORTCUT_HELP } from "../model/shortcuts";
import { Dialog } from "../primitives/Dialog";
import { Kbd } from "../primitives/Kbd";
import { useReview } from "../state/context";

/** Every shortcut, opened with "?". */
export function ShortcutsDialog() {
  const { helpOpen, setHelpOpen } = useReview();
  return (
    <Dialog open={helpOpen} onClose={() => setHelpOpen(false)} title="Keyboard shortcuts">
      <dl className="rv:grid rv:grid-cols-[auto_1fr] rv:items-center rv:gap-x-6 rv:gap-y-2.5 rv:text-sm">
        {SHORTCUT_HELP.map((entry) => (
          <div key={entry.label} className="rv:contents">
            <dt className="rv:flex rv:gap-1">
              {entry.keys.map((key) =>
                key === "…" ? (
                  <span key={key} className="rv:text-subtle">
                    …
                  </span>
                ) : (
                  <Kbd key={key}>{key}</Kbd>
                )
              )}
            </dt>
            <dd className="rv:text-muted">{entry.label}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
