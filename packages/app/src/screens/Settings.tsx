import type { WritingStyle } from "@onion-review/schema";
import { SlidersHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { iconButton } from "../styles";

const STYLES: { value: WritingStyle; label: string; text: string }[] = [
  {
    value: "ste",
    label: "Simplified Technical English",
    text: "Short sentences, one idea each, common words. The rules of aircraft manuals.",
  },
  { value: "detailed", label: "Detailed Claudish", text: "Full prose that explains more, in longer sentences." },
  { value: "caveman", label: "Caveman", text: "As short as it gets. Fragments, facts only." },
];

interface Props {
  style: WritingStyle;
  onStyleChange: (style: WritingStyle) => void;
}

/** The settings for new reviews, in a panel under its button. */
export function Settings({ style, onStyleChange }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !root.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((shown) => !shown)}
        aria-expanded={open}
        aria-label="Settings"
        title="Settings"
        className={iconButton}
      >
        <SlidersHorizontal className="size-4" aria-hidden />
      </button>
      {open && (
        <div className="absolute top-9 right-0 z-10 w-80 space-y-3 rounded-lg bg-(--orv-surface) p-4 shadow-lg ring-1 ring-(--orv-line)">
          <fieldset className="space-y-1">
            <legend className="pb-1 text-[13px] font-semibold">How new reviews are written</legend>
            {STYLES.map((option) => (
              <label
                key={option.value}
                className="flex cursor-pointer gap-2.5 rounded-md px-2 py-2 transition-colors hover:bg-(--orv-sunken)"
              >
                <input
                  type="radio"
                  name="writing-style"
                  checked={style === option.value}
                  onChange={() => onStyleChange(option.value)}
                  className="mt-1 accent-(--orv-accent)"
                />
                <span className="space-y-0.5">
                  <span className="block text-[13px] font-medium">{option.label}</span>
                  <span className="block text-[12px] leading-snug text-(--orv-muted)">{option.text}</span>
                </span>
              </label>
            ))}
          </fieldset>
        </div>
      )}
    </div>
  );
}
