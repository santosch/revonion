// Class names the app's screens share, on the review UI's theme variables (--orv-*).

const BUTTON = "inline-flex shrink-0 items-center gap-1.5 rounded-md font-medium transition-colors disabled:opacity-40";
const SIZE = { sm: "h-8 px-3 text-[13px]", md: "h-9 px-3.5 text-sm" } as const;
const VARIANT = {
  primary: "bg-(--orv-accent) text-(--orv-on-accent) hover:opacity-90",
  secondary: "border border-(--orv-line-strong) hover:bg-(--orv-sunken)",
} as const;

export const button = (variant: keyof typeof VARIANT, size: keyof typeof SIZE = "md") =>
  `${BUTTON} ${SIZE[size]} ${VARIANT[variant]}`;

export const iconButton =
  "flex size-7 items-center justify-center rounded-md text-(--orv-muted) transition-colors hover:bg-(--orv-sunken) hover:text-(--orv-fg)";

export const textInput =
  "h-9 min-w-0 flex-1 rounded-md border border-(--orv-line-strong) bg-transparent px-3 text-sm transition-colors placeholder:text-(--orv-subtle) focus:border-(--orv-accent) focus:outline-none";

export const errorBox =
  "max-h-60 overflow-auto rounded-lg bg-(--orv-needs-soft) p-4 text-[12px] whitespace-pre-wrap text-(--orv-needs-text)";
