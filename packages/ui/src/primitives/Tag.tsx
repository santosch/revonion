import type { ReactNode } from "react";
import { cx } from "../util";

export type Tone = "approve" | "harmless" | "routine" | "trivial" | "needs" | "accent" | "neutral";

const TONES: Record<Tone, string> = {
  approve: "or:bg-approve-soft or:text-approve-text",
  harmless: "or:bg-harmless-soft or:text-muted",
  routine: "or:bg-routine-soft or:text-routine-text",
  trivial: "or:bg-trivial-soft or:text-trivial-text",
  needs: "or:bg-needs-soft or:text-needs-text",
  accent: "or:bg-accent-soft or:text-accent",
  neutral: "or:bg-sunken or:text-muted",
};

/** A small coloured label. Colour carries meaning only: see the tones in docs/design.md. */
export function Tag({ tone, children, title }: { tone: Tone; children: ReactNode; title?: string | undefined }) {
  return (
    <span
      title={title}
      className={cx(
        "or:inline-flex or:shrink-0 or:items-center or:gap-1 or:rounded-full or:px-2 or:py-px or:text-xs or:font-medium or:whitespace-nowrap",
        TONES[tone]
      )}
    >
      {children}
    </span>
  );
}

const DOTS: Record<Tone, string> = {
  approve: "or:bg-approve",
  harmless: "or:bg-harmless",
  routine: "or:bg-routine",
  trivial: "or:bg-trivial",
  needs: "or:bg-needs",
  accent: "or:bg-accent",
  neutral: "or:bg-subtle",
};

export function Dot({ tone, label }: { tone: Tone; label?: string | undefined }) {
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      title={label}
      className={cx("or:inline-block or:size-2 or:shrink-0 or:rounded-full", DOTS[tone])}
    />
  );
}
