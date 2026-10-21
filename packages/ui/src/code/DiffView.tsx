import { Fragment, Suspense, use, useRef, type CSSProperties, type ReactNode } from "react";
import { tokenize, tokenizeDiff, type FileSources, type Token } from "../highlight/highlighter";
import { codeWidth, lineKey, toSplitRows, type CodeLine } from "../model/diff";
import type { Language } from "../model/language";
import type { DiffMode } from "../model/preferences";
import { cx } from "../util";
import { useFitsInWidth } from "./useFitsInWidth";
import { PAGE_INSET } from "../primitives/layout";

// Code is laid out as one grid per block: every row shares the same columns, so the two halves of
// a side-by-side diff stay aligned. Code columns are at least as wide as the longest line, so
// lines never wrap; when the screen is narrower, the whole block scrolls sideways as one.

/** "plain" is code that isn't a diff (a snippet): one line number, no signs. */
export type CodeViewMode = DiffMode | "plain";

const BACKGROUND: Record<CodeLine["kind"], string> = {
  add: "or:bg-add-soft",
  del: "or:bg-del-soft",
  ctx: "",
};

const SIGN: Record<CodeLine["kind"], string> = { add: "+", del: "−", ctx: "" };

/** The background of a line: its change, or the anchor highlight when a question points at it. */
const lineBackground = (line: CodeLine) => (line.marked ? "or:bg-mark" : BACKGROUND[line.kind]);

/** The first cell of a line carries the marker bar for anchored lines. */
const markerBar = (line: CodeLine) => line.marked && "or:shadow-[inset_3px_0_0_var(--orv-accent)]";

// Gutters are sized in `ch` like the code, so the width a block needs can be computed exactly.
const NUMBER = 6;
const SIGN_WIDTH = 2;
const CODE_PADDING = 4;

const numberCell = "or:pr-[1ch] or:text-right or:text-subtle or:select-none";

function NumberCell({
  line,
  value,
  first = false,
  className,
}: {
  line: CodeLine;
  value: number | undefined;
  first?: boolean;
  className?: string | false;
}) {
  return <span className={cx(numberCell, lineBackground(line), first && markerBar(line), className)}>{value}</span>;
}

function SignCell({ line }: { line: CodeLine }) {
  return (
    <span
      className={cx(
        "or:select-none",
        lineBackground(line),
        line.kind === "add" && "or:text-add",
        line.kind === "del" && "or:text-del"
      )}
    >
      {SIGN[line.kind]}
    </span>
  );
}

function CodeCell({ line, tokens }: { line: CodeLine; tokens: Token[] | undefined }) {
  return (
    <code className={cx("or:pr-[3ch] or:whitespace-pre or:[tab-size:4]", lineBackground(line))}>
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

function Grid({ columns, children }: { columns: string; children: ReactNode }) {
  return (
    <div className="or:overflow-x-auto">
      <div className="or:grid or:w-max or:min-w-full or:py-1.5" style={{ gridTemplateColumns: columns }}>
        {children}
      </div>
    </div>
  );
}

// The outer columns also hold the page's side padding, so row colours run to the edges while the
// line numbers and code still line up with the page's text.
const FIRST_NUMBER = `calc(${NUMBER}ch + var(--or-page-inset))`;

const codeColumn = (lines: CodeLine[], last = false) =>
  last
    ? `minmax(calc(${codeWidth(lines) + CODE_PADDING}ch + var(--or-page-inset)), 1fr)`
    : `minmax(${codeWidth(lines) + CODE_PADDING}ch, 1fr)`;

/** The width side by side needs: two halves of number, sign and the longest line. */
const splitWidth = (lines: CodeLine[]) => 2 * (NUMBER + SIGN_WIDTH + codeWidth(lines) + CODE_PADDING);

function UnifiedRows({ lines, tokens }: { lines: CodeLine[]; tokens: Token[][] | null }) {
  return (
    <Grid columns={`${FIRST_NUMBER} ${NUMBER}ch ${SIGN_WIDTH}ch ${codeColumn(lines, true)}`}>
      {lines.map((line, i) => (
        <Fragment key={lineKey(line)}>
          <NumberCell line={line} value={line.oldNo} first />
          <NumberCell line={line} value={line.newNo} />
          <SignCell line={line} />
          <CodeCell line={line} tokens={tokens?.[i]} />
        </Fragment>
      ))}
    </Grid>
  );
}

function EmptyHalf({ divider }: { divider: boolean }) {
  return (
    <>
      <span className={cx("or:bg-sunken/60", divider && "or:border-l or:border-line")} />
      <span className="or:bg-sunken/60" />
      <span className="or:bg-sunken/60" />
    </>
  );
}

function SplitRows({ lines, tokens }: { lines: CodeLine[]; tokens: Token[][] | null }) {
  // Both halves get the width of the longest line on either side, so they line up.
  return (
    <Grid
      columns={`${FIRST_NUMBER} ${SIGN_WIDTH}ch ${codeColumn(lines)} ${NUMBER}ch ${SIGN_WIDTH}ch ${codeColumn(lines, true)}`}
    >
      {toSplitRows(lines).map((row) => {
        const left = row.left === undefined ? undefined : lines[row.left];
        const right = row.right === undefined ? undefined : lines[row.right];
        return (
          <Fragment key={`${row.left ?? ""}/${row.right ?? ""}`}>
            {left ? (
              <>
                <NumberCell line={left} value={left.oldNo} first />
                <SignCell line={left} />
                <CodeCell line={left} tokens={row.left === undefined ? undefined : tokens?.[row.left]} />
              </>
            ) : (
              <EmptyHalf divider={false} />
            )}
            {right ? (
              <>
                <NumberCell line={right} value={right.newNo} first className="or:border-l or:border-line" />
                <SignCell line={right} />
                <CodeCell line={right} tokens={row.right === undefined ? undefined : tokens?.[row.right]} />
              </>
            ) : (
              <EmptyHalf divider />
            )}
          </Fragment>
        );
      })}
    </Grid>
  );
}

function PlainRows({ lines, tokens }: { lines: CodeLine[]; tokens: Token[][] | null }) {
  return (
    <Grid columns={`${FIRST_NUMBER} ${codeColumn(lines, true)}`}>
      {lines.map((line, i) => (
        <Fragment key={lineKey(line)}>
          <NumberCell line={line} value={line.newNo} first className="or:pr-[2ch]" />
          <CodeCell line={line} tokens={tokens?.[i]} />
        </Fragment>
      ))}
    </Grid>
  );
}

/** Side by side only helps when there are two sides: a new or deleted file reads better in one column. */
const isOneSided = (lines: CodeLine[]) => lines.every((l) => l.kind === "add") || lines.every((l) => l.kind === "del");

function Rows({ lines, tokens, mode }: { lines: CodeLine[]; tokens: Token[][] | null; mode: CodeViewMode }) {
  if (mode === "split") return <SplitRows lines={lines} tokens={tokens} />;
  if (mode === "plain") return <PlainRows lines={lines} tokens={tokens} />;
  return <UnifiedRows lines={lines} tokens={tokens} />;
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
 * Lines of code, as a side-by-side or unified diff or as plain code. Lines never wrap. Side by side
 * is used when it fits without hiding a half off-screen; otherwise (and for one-sided changes like
 * a new file) the block shows unified. With `file`, lines are highlighted in the context of the
 * whole file; plain text shows until highlighting is ready.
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
  const container = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  // The code sits inside the page inset (at most 40px on each side).
  const fits = useFitsInWidth(container, probe, splitWidth(lines), 80);
  const wanted = mode === "split" && !isOneSided(lines);
  const shown: CodeViewMode = mode === "split" && !(wanted && fits) ? "unified" : mode;
  return (
    <div ref={container} className="or:relative or:font-mono or:text-[12.5px] or:leading-5">
      <span ref={probe} aria-hidden className="or:invisible or:absolute or:whitespace-pre">
        0000000000
      </span>
      {wanted && !fits && (
        <p className={cx("or:border-b or:border-line or:py-1 or:font-sans or:text-[11px] or:text-subtle", PAGE_INSET)}>
          Lines too long for side by side here, so this part is shown unified.
        </p>
      )}
      {lang ? (
        <Suspense fallback={<Rows lines={lines} tokens={null} mode={shown} />}>
          <Highlighted lines={lines} lang={lang} file={file} mode={shown} />
        </Suspense>
      ) : (
        <Rows lines={lines} tokens={null} mode={shown} />
      )}
    </div>
  );
}
