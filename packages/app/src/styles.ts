// Class names the app's screens share, on the review UI's theme variables (--rv-*).

const BUTTON = "inline-flex shrink-0 items-center gap-1.5 rounded-md font-medium transition-colors disabled:opacity-40";
const SIZE = { sm: "h-8 px-3 text-[13px]", md: "h-9 px-3.5 text-sm" } as const;
const VARIANT = {
  primary: "bg-(--rv-accent) text-(--rv-on-accent) hover:opacity-90",
  secondary: "border border-(--rv-line-strong) hover:bg-(--rv-sunken)",
} as const;

export const button = (variant: keyof typeof VARIANT, size: keyof typeof SIZE = "md") =>
  `${BUTTON} ${SIZE[size]} ${VARIANT[variant]}`;

export const iconButton =
  "flex size-7 items-center justify-center rounded-md text-(--rv-muted) transition-colors hover:bg-(--rv-sunken) hover:text-(--rv-fg)";

export const textInput =
  "h-9 min-w-0 flex-1 rounded-md border border-(--rv-line-strong) bg-transparent px-3 text-sm transition-colors placeholder:text-(--rv-subtle) focus:border-(--rv-accent) focus:outline-none";

export const errorBox =
  "max-h-60 overflow-auto rounded-lg bg-(--rv-needs-soft) p-4 text-[12px] whitespace-pre-wrap text-(--rv-needs-text)";
