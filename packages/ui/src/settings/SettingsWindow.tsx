import { X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { cx } from "../util";

/** One section of the settings: its entry in the list on the left, and what it shows. */
export interface SettingsPane<Id extends string = string> {
  id: Id;
  label: string;
  icon: LucideIcon;
  /** What the section is about, under its title. */
  text: string;
  /** Something waits there (a newer version): a dot on its entry, and what the dot means. */
  dot?: string;
  content: ReactNode;
}

/**
 * The settings: one window over the page, its sections in a list on the left, the chosen one on
 * the right. The same window wherever settings open (the list of PRs, a review, a host's review);
 * each place lists the sections that make sense there.
 */
export function SettingsWindow<Id extends string>({
  shown,
  onShow,
  panes,
  theme,
}: {
  /** The section shown; null closes the window. */
  shown: Id | null;
  onShow: (id: Id | null) => void;
  panes: SettingsPane<Id>[];
  /** Outside a review (whose colours it takes otherwise), the theme it shows in. */
  theme?: "light" | "dark" | "system";
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (shown && !element.open) {
      element.showModal();
      content.current?.focus({ preventScroll: true });
    }
    if (!shown && element.open) element.close();
  }, [shown]);

  const pane = panes.find((p) => p.id === shown) ?? panes[0];
  return (
    <dialog
      ref={dialog}
      {...(theme ? { "data-theme": theme } : {})}
      aria-label="Settings"
      onClose={() => onShow(null)}
      // A click on the backdrop (the dialog element itself, outside its content) closes it.
      onClick={(event) => event.target === dialog.current && onShow(null)}
      className={cx(
        theme && "rv-root",
        "rv:m-auto rv:h-[min(640px,calc(100vh-4rem))] rv:max-h-none rv:w-[min(880px,calc(100vw-2rem))] rv:max-w-none rv:overflow-hidden rv:rounded-xl rv:border-0 rv:bg-surface rv:p-0 rv:text-fg rv:shadow-2xl rv:ring-1 rv:ring-line-strong rv:backdrop:bg-black/40 rv:backdrop:backdrop-blur-[2px]"
      )}
    >
      {shown && pane && (
        <div className="rv:flex rv:h-full">
          <nav className="rv:flex rv:w-56 rv:shrink-0 rv:flex-col rv:gap-0.5 rv:bg-sidebar rv:p-3 rv:max-sm:w-14">
            <p className="rv:px-2.5 rv:pt-1 rv:pb-3 rv:text-[12px] rv:font-semibold rv:tracking-wide rv:text-subtle rv:max-sm:hidden">
              Settings
            </p>
            {panes.map(({ id, label, icon: Icon, dot }) => (
              <button
                key={id}
                type="button"
                aria-current={id === pane.id ? "page" : undefined}
                onClick={() => onShow(id)}
                title={label}
                className={cx(
                  "rv:flex rv:h-9 rv:items-center rv:gap-2.5 rv:rounded-md rv:px-2.5 rv:text-[13.5px] rv:transition-colors",
                  id === pane.id
                    ? "rv:bg-surface rv:text-fg rv:shadow-sm rv:ring-1 rv:ring-line"
                    : "rv:text-muted rv:hover:bg-sunken rv:hover:text-fg"
                )}
              >
                <span className="rv:relative rv:shrink-0">
                  <Icon className="rv:size-4" aria-hidden />
                  {/* A dot on the entry, where the narrow list still shows it. */}
                  {dot && (
                    <span
                      className="rv:absolute rv:-top-0.5 rv:-right-0.5 rv:size-2 rv:rounded-full rv:bg-accent rv:ring-2 rv:ring-sidebar"
                      aria-label={dot}
                    />
                  )}
                </span>
                <span className="rv:max-sm:hidden">{label}</span>
              </button>
            ))}
          </nav>
          <div className="rv:flex rv:min-w-0 rv:flex-1 rv:flex-col">
            <header className="rv:flex rv:items-start rv:gap-4 rv:border-b rv:border-line rv:px-8 rv:pt-6 rv:pb-5">
              <div className="rv:min-w-0 rv:flex-1 rv:space-y-1">
                <h2 className="rv:text-[18px] rv:font-semibold rv:tracking-tight">{pane.label}</h2>
                <p className="rv:text-[13px] rv:text-muted">{pane.text}</p>
              </div>
              <button
                type="button"
                onClick={() => onShow(null)}
                aria-label="Close settings"
                className="rv:-mr-2 rv:flex rv:size-8 rv:items-center rv:justify-center rv:rounded-md rv:text-muted rv:transition-colors rv:hover:bg-sunken rv:hover:text-fg"
              >
                <X className="rv:size-4" aria-hidden />
              </button>
            </header>
            {/* Has the focus when the window opens, so the arrow keys scroll it and no button looks chosen. */}
            <div
              ref={content}
              tabIndex={-1}
              className="rv:min-h-0 rv:flex-1 rv:overflow-y-auto rv:px-8 rv:py-6 rv:outline-none"
            >
              {pane.content}
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}
