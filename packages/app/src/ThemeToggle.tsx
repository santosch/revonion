import { Monitor, Moon, Sun } from "lucide-react";
import { nextTheme, type Theme } from "./theme";

const ICONS = { system: Monitor, light: Sun, dark: Moon } as const;
const LABELS: Record<Theme, string> = { system: "Theme follows the system", light: "Light theme", dark: "Dark theme" };

/** Cycles system → light → dark. */
export function ThemeToggle({ theme, onChange }: { theme: Theme; onChange: (theme: Theme) => void }) {
  const Icon = ICONS[theme];
  return (
    <button
      type="button"
      onClick={() => onChange(nextTheme(theme))}
      title={`${LABELS[theme]} (click to change)`}
      aria-label={LABELS[theme]}
      className="flex size-7 items-center justify-center rounded-md text-(--orv-muted) hover:bg-(--orv-sunken) hover:text-(--orv-fg)"
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}
