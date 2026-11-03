import { cx } from "../util";

export interface Segment<T extends string> {
  value: T;
  label: string;
  title?: string;
}

/** A small switch between a few values, e.g. side by side / unified. */
export function SegmentedControl<T extends string>({
  label,
  value,
  segments,
  onChange,
}: {
  label: string;
  value: T;
  segments: Segment<T>[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="or:inline-flex or:rounded-md or:bg-sunken or:p-0.5">
      {segments.map((segment) => (
        <button
          key={segment.value}
          type="button"
          role="radio"
          aria-checked={segment.value === value}
          title={segment.title}
          onClick={() => onChange(segment.value)}
          className={cx(
            "or:h-6 or:rounded or:px-2 or:text-xs or:font-medium or:whitespace-nowrap or:transition-colors",
            segment.value === value
              ? "or:bg-surface or:text-fg or:shadow-xs"
              : "or:text-muted or:transition-colors or:hover:text-fg"
          )}
        >
          {segment.label}
        </button>
      ))}
    </div>
  );
}
