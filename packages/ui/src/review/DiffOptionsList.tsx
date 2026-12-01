import type { DiffOptions } from "../model/preferences";
import { Switch } from "../primitives/Switch";

const OPTIONS: { key: keyof DiffOptions; label: string; text: string }[] = [
  {
    key: "hideWhitespace",
    label: "Hide whitespace changes",
    text: "Lines that differ only in whitespace show as unchanged. Where indentation carries meaning (Python, YAML…), it still counts.",
  },
  {
    key: "foldFormatting",
    label: "Fold formatting changes",
    text: "Changes that only reformat (whitespace, line breaks, a formatter's run) fold into one row, a click opens them.",
  },
  {
    key: "showMoves",
    label: "Show moved code as moved",
    text: "Code that only moved is one row where it left and one where it arrives, with only what changed on the way.",
  },
  {
    key: "usageCounts",
    label: "Count usages",
    text: "A new function, type or component carries how often the repository uses it; a click lists the places.",
  },
];

/** What the diff does to make less to read, one switch each: in the review's diff menu and in a host's settings. */
export function DiffOptionsList({
  options,
  onChange,
}: {
  options: DiffOptions;
  onChange: (options: DiffOptions) => void;
}) {
  return (
    <div className="rv:space-y-4">
      {OPTIONS.map(({ key, label, text }) => (
        <Switch key={key} label={label} checked={options[key]} onChange={(on) => onChange({ ...options, [key]: on })}>
          {text}
        </Switch>
      ))}
    </div>
  );
}
