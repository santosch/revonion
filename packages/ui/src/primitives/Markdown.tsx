import type { ComponentProps } from "react";
import ReactMarkdown, { defaultUrlTransform, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { remarkSafeHtml } from "./markdown-html";
import { cx } from "../util";
import { ZoomableImage } from "./ZoomableImage";

// Raw HTML in Markdown is not rendered (react-markdown's default), but for the few tags comments use
// for structure (`<details>`, `<code>`, `<br>`…, see markdown-html), and unsafe link protocols are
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

/** Where GitHub keeps what people attach to comments, and its proxy for other images. */
const GITHUB_IMAGE_HOST = /(^|\.)(github\.com|githubusercontent\.com)$/i;

/** Whether an image comes from GitHub (or the review itself): showing it tells nobody else. */
function fromGitHub(src: string): boolean {
  if (EMBEDDED_IMAGE.test(src)) return true;
  try {
    const url = new URL(src);
    return url.protocol === "https:" && GITHUB_IMAGE_HOST.test(url.hostname);
  } catch {
    return false;
  }
}

/** An image from elsewhere, as a link: loading it would tell its host who reads the comment. */
function ImageLink({ src, alt, href }: { src: string; alt: string; href?: string | undefined }) {
  return (
    <a href={href ?? src} target="_blank" rel="noreferrer">
      {`Image: ${alt || URL.parse(src)?.hostname || src}`}
    </a>
  );
}

/** For text anyone can write (comments on GitHub): only GitHub's images show. */
const OTHERS_COMPONENTS = {
  ...COMPONENTS,
  a: (props: ComponentProps<"a"> & ExtraProps) => {
    const only = props.node?.children.length === 1 ? props.node.children[0] : undefined;
    const src = only?.type === "element" && only.tagName === "img" ? only.properties.src : undefined;
    if (typeof src === "string" && !fromGitHub(src)) {
      const alt = only?.type === "element" && typeof only.properties.alt === "string" ? only.properties.alt : "";
      return <ImageLink src={src} alt={alt} href={props.href} />;
    }
    return Link(props);
  },
  img: (props: ComponentProps<"img"> & ExtraProps) =>
    typeof props.src === "string" && props.src && !fromGitHub(props.src) ? (
      <ImageLink src={props.src} alt={props.alt ?? ""} />
    ) : (
      Image(props)
    ),
};

/**
 * Markdown text. `from: "others"` is for text anyone may have written: images from outside GitHub
 * show as links.
 */
export function Markdown({
  children,
  className,
  from = "review",
}: {
  children: string;
  className?: string;
  from?: "review" | "others";
}) {
  return (
    <div className={cx("rv-prose", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkSafeHtml]}
        components={from === "others" ? OTHERS_COMPONENTS : COMPONENTS}
        urlTransform={urlTransform}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
