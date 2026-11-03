import { AppHeader } from "../AppHeader";
import type { Theme } from "../theme";

/** The app on `onion-review serve`, opened without the link that lets it in. */
export function Locked({ theme, onThemeChange }: { theme: Theme; onThemeChange: (theme: Theme) => void }) {
  return (
    <div data-theme={theme} className="or-root flex h-full flex-col">
      <AppHeader theme={theme} onThemeChange={onThemeChange} />
      <main className="mx-auto max-w-lg space-y-3 px-6 pt-24 text-center">
        <h1 className="text-xl font-semibold">Open onion-review from its link</h1>
        <p className="text-[15px] leading-relaxed text-(--orv-muted)">
          Start it with <code className="font-mono">onion-review</code>, or open the link that{" "}
          <code className="font-mono">onion-review serve</code> printed. The link lets this browser use the reviews on
          this machine.
        </p>
      </main>
    </div>
  );
}
