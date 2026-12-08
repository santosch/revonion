import { CircleArrowUp } from "lucide-react";
import type { Updates } from "./settings/updates";

/**
 * In the header, while a newer Revonion is out: an icon in the accent colour, quiet as the
 * header's other icons, that opens the settings on the updates. Nothing otherwise.
 */
export function UpdateButton({ updates, onOpen }: { updates: Updates; onOpen: () => void }) {
  if (!updates.status?.available) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      data-rv-tip="A newer Revonion is out"
      aria-label="A newer Revonion is out"
      className="flex size-7 items-center justify-center rounded-md text-(--rv-accent) transition-colors hover:bg-(--rv-accent-soft)"
    >
      <CircleArrowUp className="size-4" aria-hidden />
    </button>
  );
}
