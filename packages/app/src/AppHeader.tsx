import type { ReactNode } from "react";
import type { Theme } from "./theme";
import { ThemeToggle } from "./ThemeToggle";

/** The bar on top of the app's own screens: its name, the screen's controls, the theme. */
export function AppHeader({
  theme,
  onThemeChange,
  children,
}: {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  children?: ReactNode;
}) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 px-6 text-sm">
      <img src="/favicon.svg" alt="" className="size-5" />
      <span className="font-semibold">onion-review</span>
      <span className="ml-auto" />
      {children}
      <ThemeToggle theme={theme} onChange={onThemeChange} />
    </header>
  );
}
