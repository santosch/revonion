import type { ComponentProps } from "react";
import ReactMarkdown, { defaultUrlTransform, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cx } from "../util";
import { ZoomableImage } from "./ZoomableImage";

// Raw HTML in Markdown is not rendered (react-markdown's default), and unsafe link protocols are
// dropped, so bundle text can't inject markup or scripts. Images open full screen.

function Link({ node, ...props }: ComponentProps<"a"> & ExtraProps) {
  // A linked image opens full screen like any other, with the link as its original.
  const only = node?.children.length === 1 ? node.children[0] : undefined;
  if (only?.type === "element" && only.tagName === "img" && typeof only.properties.src === "string") {
    const alt = typeof only.properties.alt === "string" ? only.properties.alt : "";
    return <ZoomableImage src={only.properties.src} alt={alt} source={props.href} />;
  }
  return <a {...props} target="_blank" rel="noreferrer" />;
}

function Image({ src, alt }: ComponentProps<"img"> & ExtraProps) {
  return typeof src === "string" && src ? <ZoomableImage src={src} alt={alt ?? ""} /> : null;
}

const COMPONENTS = { a: Link, img: Image };

/** Images may be embedded as data URLs (downloaded with the review); links may not. */
const EMBEDDED_IMAGE = /^data:image\/[a-z0-9.+-]+[;,]/i;
const urlTransform = (url: string, key: string) =>
  key === "src" && EMBEDDED_IMAGE.test(url) ? url : defaultUrlTransform(url);

export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cx("or-prose", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS} urlTransform={urlTransform}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
