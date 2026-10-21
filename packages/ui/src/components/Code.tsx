import type { Anchor, CodeSnippet, FileChange, Hunk } from "@onion-review/schema";
import { ArrowRight, FileCode } from "lucide-react";
import { Suspense, use, type CSSProperties, type ReactNode } from "react";
import { useReview } from "../context";
import { languageFor, tokenize, tokenizeDiff, type FileSources, type Token } from "../highlight/highlighter";
import { anchorExcerpt, lineKey, parsePatch, snippetLines, type CodeLine } from "../model/diff";
import { cx } from "../util";

const ROW: Record<CodeLine["kind"], string> = {
  add: "or:bg-add-soft",
  del: "or:bg-del-soft",
  ctx: "",
};

const SIGN: Record<CodeLine["kind"], string> = { add: "+", del: "-", ctx: " " };

function Lines({ lines, tokens, diff }: { lines: CodeLine[]; tokens: Token[][] | null; diff: boolean }) {
  return (
    <>
      {lines.map((line, i) => (
        <div
          key={lineKey(line)}
          className={cx(
            "or:flex",
            line.marked ? "or:bg-mark or:shadow-[inset_3px_0_0_var(--orv-accent)]" : ROW[line.kind]
          )}
        >
          {diff && (
            <span className="or:w-11 or:shrink-0 or:pr-2 or:text-right or:text-subtle or:select-none">
              {line.oldNo}
            </span>
          )}
          <span className="or:w-11 or:shrink-0 or:pr-2 or:text-right or:text-subtle or:select-none">{line.newNo}</span>
          {diff && (
            <span
              className={cx(
                "or:w-4 or:shrink-0 or:select-none",
                line.kind === "add" && "or:text-add",
                line.kind === "del" && "or:text-del"
              )}
            >
              {SIGN[line.kind]}
            </span>
          )}
          <code className="or:pr-4 or:whitespace-pre">
            {tokens?.[i]
              ? tokens[i].map((token) => (
                  <span key={token.offset} className="or-tok" style={token.style as CSSProperties}>
                    {token.content}
                  </span>
                ))
              : line.text || " "}
          </code>
        </div>
      ))}
    </>
  );
}

function HighlightedLines({
  lines,
  lang,
  diff,
  file,
}: {
  lines: CodeLine[];
  lang: string;
  diff: boolean;
  file: FileSources | undefined;
}) {
  const tokens = use(file ? tokenizeDiff(file, lines, lang) : tokenize(lines.map((l) => l.text).join("\n"), lang));
  return <Lines lines={lines} tokens={tokens} diff={diff} />;
}

/**
 * Numbered, highlighted lines. `diff` adds old line numbers and +/- signs. With `file`, lines are
 * highlighted in the context of the whole file.
 */
export function CodeView({
  lines,
  lang,
  diff = true,
  file,
}: {
  lines: CodeLine[];
  lang: string | null;
  diff?: boolean;
  file?: FileSources;
}) {
  return (
    <div className="or:overflow-x-auto or:py-1 or:font-mono or:text-[12.5px] or:leading-5">
      <div className="or:min-w-max">
        {lang ? (
          <Suspense fallback={<Lines lines={lines} tokens={null} diff={diff} />}>
            <HighlightedLines lines={lines} lang={lang} diff={diff} file={file} />
          </Suspense>
        ) : (
          <Lines lines={lines} tokens={null} diff={diff} />
        )}
      </div>
    </div>
  );
}

const STATUS: Record<FileChange["status"], string> = {
  added: "new file",
  modified: "",
  deleted: "deleted",
  renamed: "renamed",
  copied: "copied",
};

export function FileHeader({ file }: { file: FileChange }) {
  return (
    <div className="or:flex or:items-center or:gap-2 or:border-b or:border-line or:bg-sunken or:px-3 or:py-1.5 or:text-xs">
      <FileCode className="or:size-3.5 or:shrink-0 or:text-subtle" aria-hidden />
      <span className="or:min-w-0 or:truncate or:font-mono or:font-medium">
        {file.previousPath ? `${file.previousPath} → ${file.path}` : file.path}
      </span>
      {STATUS[file.status] && <span className="or:text-subtle">{STATUS[file.status]}</span>}
      <span className="or:ml-auto or:shrink-0 or:font-mono">
        <span className="or:text-add">+{file.additions}</span> <span className="or:text-del">−{file.deletions}</span>
      </span>
    </div>
  );
}

/** One file of a group with the group's hunks in it. */
export function FileDiff({ file, hunks }: { file: FileChange; hunks: Hunk[] }) {
  const lang = languageFor(file.path, file.language);
  return (
    <div className="or:overflow-hidden or:rounded-md or:border or:border-line or:bg-surface">
      <FileHeader file={file} />
      {hunks.length === 0 && (
        <p className="or:px-3 or:py-2 or:text-xs or:text-muted">
          {file.binary
            ? "Binary file, not shown."
            : file.status === "renamed" && file.additions + file.deletions === 0
              ? "Moved without content changes."
              : "Not shown here; see “Not analysed”."}
        </p>
      )}
      {hunks.map((hunk, i) => (
        <div key={hunk.id} className={cx(i > 0 && "or:border-t or:border-dashed or:border-line")}>
          <CodeView lines={parsePatch(hunk)} lang={lang} file={file} />
        </div>
      ))}
    </div>
  );
}

function Frame({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="or:overflow-hidden or:rounded-md or:border or:border-line or:bg-surface">
      <div className="or:flex or:items-center or:gap-2 or:border-b or:border-line or:bg-sunken or:px-3 or:py-1.5 or:text-xs">
        <FileCode className="or:size-3.5 or:shrink-0 or:text-subtle" aria-hidden />
        <span className="or:min-w-0 or:truncate or:font-mono">{title}</span>
        {action && <span className="or:ml-auto or:shrink-0">{action}</span>}
      </div>
      {children}
    </div>
  );
}

const range = (start: number, end: number) => (start === end ? `${start}` : `${start}–${end}`);

/** The code an anchor points at, with a little context and a link to its group. */
export function AnchorView({ anchor, showGroupLink = true }: { anchor: Anchor; showGroupLink?: boolean }) {
  const { model, openGroup, view } = useReview();
  const ref = anchor.hunkId ? model.hunkById.get(anchor.hunkId) : undefined;
  const group = anchor.hunkId ? model.groupByHunk.get(anchor.hunkId) : undefined;
  const title = `${anchor.path}:${range(anchor.startLine, anchor.endLine)}`;
  const link =
    showGroupLink && group && view !== "details" ? (
      <button
        type="button"
        onClick={() => openGroup(group.id, "details")}
        className="or:inline-flex or:items-center or:gap-1 or:text-accent or:hover:underline"
      >
        in {group.title} <ArrowRight className="or:size-3" aria-hidden />
      </button>
    ) : undefined;

  if (ref) {
    return (
      <Frame title={title} action={link}>
        <CodeView
          lines={anchorExcerpt(parsePatch(ref.hunk), anchor)}
          lang={languageFor(ref.file.path, ref.file.language)}
          file={ref.file}
        />
      </Frame>
    );
  }
  if (anchor.snippet) {
    return (
      <Frame title={title} action={link}>
        <CodeView
          lines={anchorExcerpt(snippetLines(anchor.snippet), { ...anchor, side: "new" })}
          lang={languageFor(anchor.snippet.path, anchor.snippet.language)}
          diff={false}
        />
      </Frame>
    );
  }
  return <p className="or:font-mono or:text-xs or:text-muted">{title}</p>;
}

/** Code from outside the diff, e.g. how the repo usually does something. */
export function SnippetView({ snippet, label }: { snippet: CodeSnippet; label?: string }) {
  const end = snippet.startLine + snippet.code.split("\n").length - 1;
  const title = `${snippet.path}:${range(snippet.startLine, end)}${snippet.ref === "base" ? " (before)" : ""}`;
  return (
    <div className="or:space-y-1">
      {label && <p className="or:text-xs or:font-medium or:text-muted">{label}</p>}
      <Frame title={title}>
        <CodeView lines={snippetLines(snippet)} lang={languageFor(snippet.path, snippet.language)} diff={false} />
      </Frame>
    </div>
  );
}
