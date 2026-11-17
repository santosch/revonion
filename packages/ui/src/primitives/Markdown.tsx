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

type Node = NonNullable<ExtraProps["node"]>["children"][number];
const isImage = (child: Node): boolean =>
  child.type === "element" && (child.tagName === "img" || (child.tagName === "a" && child.children.some(isImage)));

/**
 * A paragraph with an image in it is a block: the image opens full screen in a dialog, and a
 * dialog (like any block) can't be inside a paragraph.
 */
function Paragraph({ node, ...props }: ComponentProps<"p"> & ExtraProps) {
  return node?.children.some(isImage) ? <div {...props} /> : <p {...props} />;
}

const COMPONENTS = { a: Link, img: Image, p: Paragraph };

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
