export type Theme = "system" | "light" | "dark";

const KEY = "onion-review:theme";
const ORDER: Theme[] = ["system", "light", "dark"];

/** The remembered theme choice; "system" (follow the OS) unless the viewer picked one. */
export function loadTheme(): Theme {
  try {
    const stored = localStorage.getItem(KEY);
    return ORDER.includes(stored as Theme) ? (stored as Theme) : "system";
  } catch {
    return "system";
  }
}

export function saveTheme(theme: Theme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Storage can be unavailable; the choice then lasts until reload.
  }
}

export function nextTheme(theme: Theme): Theme {
  return ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length]!;
}
