import type { Agent, Runner, WritingStyle } from "@revonion/schema";
import { SlidersHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { iconButton } from "../styles";

interface Choice<T> {
  value: T;
  label: string;
  text: string;
}

const RUNNERS: Choice<Runner>[] = [
  { value: "local", label: "This machine", text: "Runs your coding agent here, on your subscription or API key." },
  {
    value: "github-actions",
    label: "GitHub Actions",
    text: "Runs in the repository's revonion workflow, on its API key.",
  },
];

const AGENTS: Choice<Agent>[] = [
  {
    value: "claude-code",
    label: "Claude Code",
    text: "Your Claude Code, as it's signed in. The analysis is tuned on it.",
  },
  { value: "codex", label: "Codex", text: "Your Codex CLI, as it's signed in. Its cost isn't limited per review." },
];

const STYLES: Choice<WritingStyle>[] = [
  {
    value: "ste",
    label: "Simplified Technical English",
    text: "Short sentences, one idea each, common words. The rules of aircraft manuals.",
  },
  { value: "detailed", label: "Detailed Claudish", text: "Full prose that explains more, in longer sentences." },
  { value: "caveman", label: "Caveman", text: "As short as it gets. Fragments, facts only." },
];

function Choices<T extends string>({
  name,
  legend,
  choices,
  value,
  onChange,
}: {
  name: string;
  legend: string;
  choices: Choice<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="space-y-1">
      <legend className="pb-1 text-[13px] font-semibold">{legend}</legend>
      {choices.map((choice) => (
        <label
          key={choice.value}
          className="flex cursor-pointer gap-2.5 rounded-md px-2 py-2 transition-colors hover:bg-(--rv-sunken)"
        >
          <input
            type="radio"
            name={name}
            checked={value === choice.value}
            onChange={() => onChange(choice.value)}
            className="mt-1 accent-(--rv-accent)"
          />
          <span className="space-y-0.5">
            <span className="block text-[13px] font-medium">{choice.label}</span>
            <span className="block text-[12px] leading-snug text-(--rv-muted)">{choice.text}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

interface Props {
  runner: Runner;
  onRunnerChange: (runner: Runner) => void;
  style: WritingStyle;
  onStyleChange: (style: WritingStyle) => void;
  agent: Agent;
  onAgentChange: (agent: Agent) => void;
}

/** The settings for new reviews, in a panel under its button. */
export function Settings({ runner, onRunnerChange, style, onStyleChange, agent, onAgentChange }: Props) {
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
        aria-label="Settings for new reviews"
        title="Settings for new reviews"
        className={iconButton}
      >
        <SlidersHorizontal className="size-4" aria-hidden />
      </button>
      {open && (
        <div className="absolute top-9 right-0 z-20 w-84 space-y-4 rounded-lg bg-(--rv-surface) p-4 shadow-lg ring-1 ring-(--rv-line)">
          <Choices
            name="runner"
            legend="Where new reviews are made"
            choices={RUNNERS}
            value={runner}
            onChange={onRunnerChange}
          />
          {runner === "local" && (
            <Choices
              name="agent"
              legend="Which agent analyses on this machine"
              choices={AGENTS}
              value={agent}
              onChange={onAgentChange}
            />
          )}
          <Choices
            name="style"
            legend="How new reviews are written"
            choices={STYLES}
            value={style}
            onChange={onStyleChange}
          />
        </div>
      )}
    </div>
  );
}
