import type { ReactNode } from "react";
import { cx } from "../util";

export type Tone = "approve" | "harmless" | "routine" | "trivial" | "needs" | "accent" | "neutral";

const TONES: Record<Tone, string> = {
  approve: "rv:bg-approve-soft rv:text-approve-text",
  harmless: "rv:bg-harmless-soft rv:text-muted",
  routine: "rv:bg-routine-soft rv:text-routine-text",
  trivial: "rv:bg-trivial-soft rv:text-trivial-text",
  needs: "rv:bg-needs-soft rv:text-needs-text",
  accent: "rv:bg-accent-soft rv:text-accent",
  neutral: "rv:bg-sunken rv:text-muted",
};

/** A small coloured label. Colour carries meaning only: see the tones in docs/design.md. */
export function Tag({ tone, children, title }: { tone: Tone; children: ReactNode; title?: string | undefined }) {
  return (
    <span
      data-rv-tip={title}
      className={cx(
        "rv:inline-flex rv:shrink-0 rv:items-center rv:gap-1 rv:rounded-full rv:px-2 rv:py-px rv:text-xs rv:font-medium rv:whitespace-nowrap",
        TONES[tone]
      )}
    >
      {children}
    </span>
  );
}

const DOTS: Record<Tone, string> = {
  approve: "rv:bg-approve",
  harmless: "rv:bg-harmless",
  routine: "rv:bg-routine",
  trivial: "rv:bg-trivial",
  needs: "rv:bg-needs",
  accent: "rv:bg-accent",
  neutral: "rv:bg-subtle",
};

export function Dot({ tone, label }: { tone: Tone; label?: string | undefined }) {
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      data-rv-tip={label}
      className={cx("rv:inline-block rv:size-2 rv:shrink-0 rv:rounded-full", DOTS[tone])}
    />
  );
}
