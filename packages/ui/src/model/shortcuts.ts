// The keyboard map, as a pure function so it can be tested and shown in the help.

export type ShortcutAction =
  | { type: "next" }
  | { type: "previous" }
  | { type: "choose"; option: number }
  | { type: "comment" }
  | { type: "leave-field" }
  | { type: "reviewed" }
  | { type: "skimmed" }
  | { type: "toggle-diff" }
  | { type: "previous-layer" }
  | { type: "next-layer" }
  | { type: "help" };

export interface KeyInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  /** Whether focus is in a text field, where plain keys type text. */
  inTextField: boolean;
}

export function resolveShortcut(input: KeyInput): ShortcutAction | null {
  const { key, ctrlKey, metaKey, altKey, inTextField } = input;
  if (inTextField) {
    if (key === "Escape") return { type: "leave-field" };
    if (key === "Enter" && (ctrlKey || metaKey)) return { type: "next" };
    return null;
  }
  if (ctrlKey || metaKey || altKey) return null;
  if (/^[1-9]$/.test(key)) return { type: "choose", option: Number(key) - 1 };
  switch (key) {
    case "ArrowRight":
    case "j":
    case "Enter":
      return { type: "next" };
    case "ArrowLeft":
    case "k":
      return { type: "previous" };
    case "c":
      return { type: "comment" };
    case "r":
      return { type: "reviewed" };
    case "s":
      return { type: "skimmed" };
    case "d":
      return { type: "toggle-diff" };
    case "[":
      return { type: "previous-layer" };
    case "]":
      return { type: "next-layer" };
    case "?":
      return { type: "help" };
    default:
      return null;
  }
}

/** The shortcuts as the help dialog lists them. */
export const SHORTCUT_HELP: { keys: string[]; label: string }[] = [
  { keys: ["→", "j", "Enter"], label: "Next decision or page" },
  { keys: ["←", "k"], label: "Previous decision or page" },
  { keys: ["1", "…", "9"], label: "Choose an option" },
  { keys: ["c"], label: "Write a comment" },
  { keys: ["Esc"], label: "Leave the comment field" },
  { keys: ["Ctrl", "Enter"], label: "Next, from inside the comment field" },
  { keys: ["r"], label: "Mark the group as reviewed" },
  { keys: ["s"], label: "Mark the group as skimmed" },
  { keys: ["d"], label: "Side by side or unified diff" },
  { keys: ["[", "]"], label: "Previous or next layer" },
  { keys: ["?"], label: "Show these shortcuts" },
];
