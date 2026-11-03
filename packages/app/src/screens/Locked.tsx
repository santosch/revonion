import { Screen, type ThemeProps } from "../Screen";

/** The app on `onion-review serve`, opened without the link that lets it in. */
export function Locked(props: ThemeProps) {
  return (
    <Screen {...props}>
      <div className="mx-auto max-w-lg space-y-3 px-6 pt-24 text-center">
        <h1 className="text-xl font-semibold">Open onion-review from its link</h1>
        <p className="text-[15px] leading-relaxed text-(--orv-muted)">
          Start it with <code className="font-mono">onion-review</code>, or open the link that{" "}
          <code className="font-mono">onion-review serve</code> printed. The link lets this browser use the reviews on
          this machine.
        </p>
      </div>
    </Screen>
  );
}
