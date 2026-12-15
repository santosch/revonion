import type { ComponentProps } from "react";
import { useDraftText } from "./useDraftText";

/**
 * A textarea for text the review keeps (an answer's comment, the review's own text): it holds the
 * text while it is written, so a keystroke renders only the field, and hands it on after a short
 * pause, when the field is left and when it goes away.
 */
export function DraftTextarea({
  value,
  onCommit,
  onBlur,
  onText,
  ...props
}: Omit<ComponentProps<"textarea">, "value" | "onChange"> & {
  value: string;
  onCommit: (text: string) => void;
  /** The text as it is typed, for what must follow it at once (and is cheap). */
  onText?: (text: string) => void;
}) {
  const { text, change, flush } = useDraftText(value, onCommit, 300);
  return (
    <textarea
      {...props}
      value={text}
      onChange={(event) => {
        change(event.target.value);
        onText?.(event.target.value);
      }}
      onBlur={(event) => {
        flush();
        onBlur?.(event);
      }}
    />
  );
}
