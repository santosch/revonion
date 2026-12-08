import { Tips, Toasts } from "@revonion/ui";
import { useRef, type ReactNode } from "react";
import type { Theme } from "./theme";
import { ThemeToggle } from "./ThemeToggle";

export interface ThemeProps {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
}

/** One of the app's own screens: its bar (the name, the screen's controls, the theme) and content. */
export function Screen({
  theme,
  onThemeChange,
  controls,
  children,
}: ThemeProps & { controls?: ReactNode; children?: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <div ref={root} data-theme={theme} className="rv-root flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 px-6 text-sm">
        <img src="/revonion.svg" alt="" className="size-5" />
        <span className="font-semibold">Revonion</span>
        <span className="ml-auto" />
        {controls}
        <ThemeToggle theme={theme} onChange={onThemeChange} />
      </header>
      <main className="relative min-h-0 flex-1 [scrollbar-gutter:stable] overflow-y-auto">{children}</main>
      <Toasts />
      <Tips root={root} />
    </div>
  );
}
