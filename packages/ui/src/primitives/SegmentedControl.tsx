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
    <div role="radiogroup" aria-label={label} className="rv:inline-flex rv:rounded-md rv:bg-sunken rv:p-0.5">
      {segments.map((segment) => (
        <button
          key={segment.value}
          type="button"
          role="radio"
          aria-checked={segment.value === value}
          data-rv-tip={segment.title}
          onClick={() => onChange(segment.value)}
          className={cx(
            "rv:h-6 rv:rounded rv:px-2 rv:text-xs rv:font-medium rv:whitespace-nowrap rv:transition-colors",
            segment.value === value
              ? "rv:bg-surface rv:text-fg rv:shadow-xs"
              : "rv:text-muted rv:transition-colors rv:hover:text-fg"
          )}
        >
          {segment.label}
        </button>
      ))}
    </div>
  );
}
