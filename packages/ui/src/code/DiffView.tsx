import { Suspense, use, type CSSProperties } from "react";
import { tokenize, tokenizeDiff, type FileSources, type Token } from "../highlight/highlighter";
import { lineKey, toSplitRows, type CodeLine } from "../model/diff";
import type { Language } from "../model/language";
import type { DiffMode } from "../model/preferences";
import { cx } from "../util";

/** "plain" is code that isn't a diff (a snippet): one line number, no signs. */
export type CodeViewMode = DiffMode | "plain";

const BACKGROUND: Record<CodeLine["kind"], string> = {
  add: "or:bg-add-soft",
  del: "or:bg-del-soft",
  ctx: "",
};

const SIGN: Record<CodeLine["kind"], string> = { add: "+", del: "−", ctx: "" };

function LineText({ line, tokens }: { line: CodeLine; tokens: Token[] | undefined }) {
  return (
    <code className="or:min-w-0 or:pr-4 or:break-all or:whitespace-pre-wrap">
      {tokens
        ? tokens.map((token) => (
            <span key={token.offset} className="or-tok" style={token.style as CSSProperties}>
              {token.content}
            </span>
          ))
        : line.text || " "}
    </code>
  );
}

const number = "or:pr-2 or:text-right or:text-subtle or:select-none";

/** The background of a line: its change, or the anchor highlight when a question points at it. */
const rowClass = (line: CodeLine) =>
  line.marked ? "or:bg-mark or:shadow-[inset_3px_0_0_var(--orv-accent)]" : BACKGROUND[line.kind];

function SignCell({ line }: { line: CodeLine }) {
  return (
    <span className={cx("or:select-none", line.kind === "add" && "or:text-add", line.kind === "del" && "or:text-del")}>
      {SIGN[line.kind]}
    </span>
  );
}

function UnifiedRows({ lines, tokens }: { lines: CodeLine[]; tokens: Token[][] | null }) {
  return lines.map((line, i) => (
    <div key={lineKey(line)} className={cx("or:grid or:grid-cols-[3rem_3rem_1.25rem_minmax(0,1fr)]", rowClass(line))}>
      <span className={number}>{line.oldNo}</span>
      <span className={number}>{line.newNo}</span>
      <SignCell line={line} />
      <LineText line={line} tokens={tokens?.[i]} />
    </div>
  ));
}

function SplitHalf({
  line,
  tokens,
  side,
}: {
  line: CodeLine | undefined;
  tokens: Token[] | undefined;
  side: "left" | "right";
}) {
  if (!line) return <div className={cx("or:bg-sunken/60", side === "right" && "or:border-l or:border-line")} />;
  return (
    <div
      className={cx(
        "or:grid or:grid-cols-[3rem_1.25rem_minmax(0,1fr)]",
        rowClass(line),
        side === "right" && "or:border-l or:border-line"
      )}
    >
      <span className={number}>{side === "left" ? line.oldNo : line.newNo}</span>
      <SignCell line={line} />
      <LineText line={line} tokens={tokens} />
    </div>
  );
}

function SplitRows({ lines, tokens }: { lines: CodeLine[]; tokens: Token[][] | null }) {
  return toSplitRows(lines).map((row) => {
    const left = row.left === undefined ? undefined : lines[row.left];
    const right = row.right === undefined ? undefined : lines[row.right];
    return (
      <div key={`${row.left ?? ""}/${row.right ?? ""}`} className="or:grid or:grid-cols-2">
        <SplitHalf line={left} tokens={row.left === undefined ? undefined : tokens?.[row.left]} side="left" />
        <SplitHalf line={right} tokens={row.right === undefined ? undefined : tokens?.[row.right]} side="right" />
      </div>
    );
  });
}

function PlainRows({ lines, tokens }: { lines: CodeLine[]; tokens: Token[][] | null }) {
  return lines.map((line, i) => (
    <div key={lineKey(line)} className={cx("or:grid or:grid-cols-[3rem_minmax(0,1fr)]", rowClass(line))}>
      <span className={cx(number, "or:pr-3")}>{line.newNo}</span>
      <LineText line={line} tokens={tokens?.[i]} />
    </div>
  ));
}

/** Side by side only helps when there are two sides: a new or deleted file reads better in one column. */
const isOneSided = (lines: CodeLine[]) => lines.every((l) => l.kind === "add") || lines.every((l) => l.kind === "del");

function Rows({ lines, tokens, mode }: { lines: CodeLine[]; tokens: Token[][] | null; mode: CodeViewMode }) {
  if (mode === "split" && !isOneSided(lines)) return <SplitRows lines={lines} tokens={tokens} />;
  if (mode === "split") return <UnifiedRows lines={lines} tokens={tokens} />;
  if (mode === "unified") return <UnifiedRows lines={lines} tokens={tokens} />;
  return <PlainRows lines={lines} tokens={tokens} />;
}

function Highlighted({
  lines,
  lang,
  file,
  mode,
}: {
  lines: CodeLine[];
  lang: Language;
  file: FileSources | undefined;
  mode: CodeViewMode;
}) {
  const tokens = use(file ? tokenizeDiff(file, lines, lang) : tokenize(lines.map((l) => l.text).join("\n"), lang));
  return <Rows lines={lines} tokens={tokens} mode={mode} />;
}

/**
 * Lines of code, as a side-by-side or unified diff or as plain code. With `file`, lines are
 * highlighted in the context of the whole file. Plain text shows until highlighting is ready.
 */
export function DiffView({
  lines,
  lang,
  mode,
  file,
}: {
  lines: CodeLine[];
  lang: Language | null;
  mode: CodeViewMode;
  file?: FileSources | undefined;
}) {
  return (
    <div className="or:py-1 or:font-mono or:text-[12.5px] or:leading-5">
      {lang ? (
        <Suspense fallback={<Rows lines={lines} tokens={null} mode={mode} />}>
          <Highlighted lines={lines} lang={lang} file={file} mode={mode} />
        </Suspense>
      ) : (
        <Rows lines={lines} tokens={null} mode={mode} />
      )}
    </div>
  );
}
