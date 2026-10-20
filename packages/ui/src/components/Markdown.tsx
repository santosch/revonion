import type { ComponentProps } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cx } from "../util";

// Raw HTML in Markdown is not rendered (react-markdown's default), so bundle text can't inject markup.

function Link(props: ComponentProps<"a">) {
  return <a {...props} target="_blank" rel="noreferrer" />;
}

const COMPONENTS = { a: Link };

export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cx("or-prose", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
