import { Monitor, Moon, Sun } from "lucide-react";
import { iconButton } from "./styles";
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
      data-rv-tip={`${LABELS[theme]} (click to change)`}
      aria-label={LABELS[theme]}
      className={iconButton}
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}
