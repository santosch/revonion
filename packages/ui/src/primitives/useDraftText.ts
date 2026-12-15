import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Text being written in a field whose value lives higher up (a review's answers, a draft a code
 * view keeps): the field holds it while it is written, so a keystroke renders the field only, not
 * what holds the value. It is handed up after a pause (`delayMs`, 0 for at once), on `flush` (on
 * leaving the field, before saving) and when the field goes away. A new value from up there, not
 * its own coming back, replaces the text.
 */
export function useDraftText(value: string, commit: (text: string) => void, delayMs = 400) {
  const [text, setText] = useState(value);
  // The last value seen from up there, and the last text handed up (or taken from there).
  const [seen, setSeen] = useState(value);
  const [handed, setHanded] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value !== handed) {
      setText(value);
      setHanded(value);
    }
  }

  const latest = useRef({ text, handed, commit });
  useLayoutEffect(() => {
    latest.current = { text, handed, commit };
  });
  const timer = useRef(0);
  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const { text: now, handed: before, commit: hand } = latest.current;
    if (now === before) return;
    latest.current = { ...latest.current, handed: now };
    hand(now);
    setHanded(now);
  }, []);

  const change = useCallback(
    (next: string) => {
      latest.current = { ...latest.current, text: next };
      setText(next);
      window.clearTimeout(timer.current);
      if (delayMs === 0) flush();
      else timer.current = window.setTimeout(flush, delayMs);
    },
    [delayMs, flush]
  );

  // Handed up when the field goes away, or the page does.
  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [flush]);

  return { text, change, flush };
}
