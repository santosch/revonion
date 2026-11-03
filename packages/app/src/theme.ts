import { readPreference, writePreference } from "@onion-review/ui";

export type Theme = "system" | "light" | "dark";

const KEY = "onion-review:theme";
const ORDER: Theme[] = ["system", "light", "dark"];

/** The remembered theme choice; "system" (follow the OS) unless the viewer picked one. */
export function loadTheme(): Theme {
  const stored = readPreference(KEY);
  return ORDER.find((theme) => theme === stored) ?? "system";
}

export function saveTheme(theme: Theme) {
  writePreference(KEY, theme);
}

export function nextTheme(theme: Theme): Theme {
  return ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length]!;
}
