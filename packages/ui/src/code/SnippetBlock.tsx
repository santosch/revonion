import type { CodeSnippet } from "@onion-review/schema";
import { snippetLines } from "../model/diff";
import { languageFor } from "../model/language";
import { CodeBlock } from "./CodeBlock";
import { DiffView } from "./DiffView";

/** Code from outside the diff, e.g. how the repository usually does something. */
export function SnippetBlock({ snippet }: { snippet: CodeSnippet }) {
  const end = snippet.startLine + snippet.code.split("\n").length - 1;
  const lines = snippet.startLine === end ? `${snippet.startLine}` : `${snippet.startLine}–${end}`;
  return (
    <CodeBlock title={`${snippet.path}:${lines}`} meta={snippet.ref === "base" ? "before the change" : undefined}>
      <DiffView lines={snippetLines(snippet)} lang={languageFor(snippet.path, snippet.language)} mode="plain" />
    </CodeBlock>
  );
}
