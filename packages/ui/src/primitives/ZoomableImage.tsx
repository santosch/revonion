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
        aria-label={alt ? `${alt}: open full screen` : "Open the image full screen"}
        data-rv-tip="Open full screen"
        className="rv:block rv:max-w-full rv:cursor-zoom-in"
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
                "rv:inline-flex rv:items-center rv:gap-1 rv:rounded-md rv:px-2 rv:py-1 rv:text-[13px] rv:text-muted",
                "rv:transition-colors rv:hover:bg-sunken rv:hover:text-fg"
              )}
            >
              Original <ExternalLink className="rv:size-3" aria-hidden />
            </a>
          )
        }
      >
        <img src={src} alt={alt} draggable={false} className="rv:max-w-none" />
      </ZoomDialog>
    </>
  );
}
