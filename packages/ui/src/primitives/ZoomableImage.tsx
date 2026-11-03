import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { cx } from "../util";
import { ZoomDialog } from "./ZoomDialog";

/**
 * An image that opens full screen on click, to pan and zoom. `source` is where it came from (an
 * embedded image's original on GitHub), linked from the full-screen view.
 */
export function ZoomableImage({
  src,
  alt,
  source,
  className,
  onError,
}: {
  src: string;
  alt: string;
  source?: string | undefined;
  className?: string;
  onError?: () => void;
}) {
  const [open, setOpen] = useState(false);
  // Browsers don't open data URLs as pages, so only a web address is linked.
  const original = source ?? (/^https?:/i.test(src) ? src : undefined);
  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          // Inside a link (an image linked to itself in Markdown), the full-screen view replaces it.
          event.preventDefault();
          setOpen(true);
        }}
        title="Open full screen"
        className="or:block or:max-w-full or:cursor-zoom-in"
      >
        <img src={src} alt={alt} loading="lazy" onError={onError} className={className} />
      </button>
      <ZoomDialog
        open={open}
        onClose={() => setOpen(false)}
        title={alt || "Image"}
        actions={
          original && (
            <a
              href={original}
              target="_blank"
              rel="noreferrer"
              className={cx(
                "or:inline-flex or:items-center or:gap-1 or:rounded-md or:px-2 or:py-1 or:text-[13px] or:text-muted",
                "or:transition-colors or:hover:bg-sunken or:hover:text-fg"
              )}
            >
              Original <ExternalLink className="or:size-3" aria-hidden />
            </a>
          )
        }
      >
        <img src={src} alt={alt} draggable={false} className="or:max-w-none" />
      </ZoomDialog>
    </>
  );
}
