import { Fragment, Suspense, use, useRef, type CSSProperties, type ReactNode } from "react";
import { tokenize, tokenizeDiff, type FileSources, type Token } from "../highlight/highlighter";
import { codeWidth, toSplitRows, type CodeLine } from "../model/diff";
import type { Language } from "../model/language";
import type { DiffMode } from "../model/preferences";
import { cx } from "../util";
import type { DiffItem } from "./items";
import { useFitsInWidth } from "./useFitsInWidth";

// Code is laid out as one grid: every row shares the same columns, so the two halves of a
// side-by-side diff stay aligned across the whole file. Code columns are at least as wide as the
// longest line, so lines never wrap; when the screen is narrower, the grid scrolls sideways as
// one. Full-width rows (gap expanders, notes) sit between the lines.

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

// The outer columns also hold the code's side padding, so row colours run to the edges.
const FIRST_NUMBER = `calc(${NUMBER}ch + var(--or-code-inset))`;

const codeColumn = (width: number, last = false) =>
  last
    ? `minmax(calc(${width + CODE_PADDING}ch + var(--or-code-inset)), 1fr)`
    : `minmax(${width + CODE_PADDING}ch, 1fr)`;

/** The width side by side needs: two halves of number, sign and the longest line. */
const splitWidth = (width: number) => 2 * (NUMBER + SIGN_WIDTH + width + CODE_PADDING);

const numberCell = "or:pr-[1ch] or:text-right or:text-subtle or:select-none";

function NumberCell({
  line,
  value,
  first = false,
  divider = false,
}: {
  line: CodeLine;
  value: number | undefined;
  first?: boolean;
  divider?: boolean;
}) {
  return (
    <span
      className={cx(
        numberCell,
        lineBackground(line),
        first && markerBar(line),
        divider && "or:border-l or:border-line"
      )}
    >
      {value}
    </span>
  );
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

function EmptyHalf({ divider }: { divider: boolean }) {
  return (
    <>
      <span className={cx("or:bg-sunken/60", divider && "or:border-l or:border-line")} />
      <span className="or:bg-sunken/60" />
      <span className="or:bg-sunken/60" />
    </>
  );
}

/** A full-width row: it spans every column and starts at the page's text edge. */
function FullRow({ tone = "gap", children }: { tone?: "gap" | "note" | undefined; children: ReactNode }) {
  return (
    <div
      className={cx("or:col-span-full or:pl-(--or-code-inset) or:font-sans", tone === "gap" && "or:bg-accent-soft/50")}
    >
      {children}
    </div>
  );
}

/** Splits items into runs of lines and the rows between them, keeping each line's index. */
function runs(items: DiffItem[]) {
  const result: ({ kind: "lines"; lines: { line: CodeLine; index: number }[] } | Extract<DiffItem, { kind: "row" }>)[] =
    [];
  let index = 0;
  for (const item of items) {
    if (item.kind === "row") {
      result.push(item);
      continue;
    }
    const last = result.at(-1);
    if (last?.kind === "lines") last.lines.push({ line: item.line, index });
    else result.push({ kind: "lines", lines: [{ line: item.line, index }] });
    index++;
  }
  return result;
}

function Rows({
  items,
  tokens,
  mode,
  width,
}: {
  items: DiffItem[];
  tokens: Token[][] | null;
  mode: CodeViewMode;
  width: number;
}) {
  const columns =
    mode === "split"
      ? `${FIRST_NUMBER} ${SIGN_WIDTH}ch ${codeColumn(width)} ${NUMBER}ch ${SIGN_WIDTH}ch ${codeColumn(width, true)}`
      : mode === "unified"
        ? `${FIRST_NUMBER} ${NUMBER}ch ${SIGN_WIDTH}ch ${codeColumn(width, true)}`
        : `${FIRST_NUMBER} ${codeColumn(width, true)}`;
  return (
    <div className="or:overflow-x-auto">
      <div className="or:grid or:w-max or:min-w-full" style={{ gridTemplateColumns: columns }}>
        {runs(items).map((run) => {
          if (run.kind === "row")
            return (
              <FullRow key={run.key} tone={run.tone}>
                {run.content}
              </FullRow>
            );
          if (mode === "split") {
            const lines = run.lines.map((l) => l.line);
            return toSplitRows(lines).map((row) => {
              const left = row.left === undefined ? undefined : run.lines[row.left];
              const right = row.right === undefined ? undefined : run.lines[row.right];
              return (
                <Fragment key={`${left?.index ?? ""}/${right?.index ?? ""}`}>
                  {left ? (
                    <>
                      <NumberCell line={left.line} value={left.line.oldNo} first />
                      <SignCell line={left.line} />
                      <CodeCell line={left.line} tokens={tokens?.[left.index]} />
                    </>
                  ) : (
                    <EmptyHalf divider={false} />
                  )}
                  {right ? (
                    <>
                      <NumberCell line={right.line} value={right.line.newNo} first divider />
                      <SignCell line={right.line} />
                      <CodeCell line={right.line} tokens={tokens?.[right.index]} />
                    </>
                  ) : (
                    <EmptyHalf divider />
                  )}
                </Fragment>
              );
            });
          }
          return run.lines.map(({ line, index }) => (
            <Fragment key={index}>
              <NumberCell line={line} value={mode === "plain" ? line.newNo : line.oldNo} first />
              {mode === "unified" && (
                <>
                  <NumberCell line={line} value={line.newNo} />
                  <SignCell line={line} />
                </>
              )}
              <CodeCell line={line} tokens={tokens?.[index]} />
            </Fragment>
          ));
        })}
      </div>
    </div>
  );
}

function Highlighted({
  items,
  lines,
  lang,
  file,
  mode,
  width,
}: {
  items: DiffItem[];
  lines: CodeLine[];
  lang: Language;
  file: FileSources | undefined;
  mode: CodeViewMode;
  width: number;
}) {
  const tokens = use(file ? tokenizeDiff(file, lines, lang) : tokenize(lines.map((l) => l.text).join("\n"), lang));
  return <Rows items={items} tokens={tokens} mode={mode} width={width} />;
}

/** Side by side only helps when there are two sides: a new or deleted file reads better in one column. */
const isOneSided = (lines: CodeLine[]) => lines.every((l) => l.kind === "add") || lines.every((l) => l.kind === "del");

/**
 * Code as a side-by-side or unified diff, or as plain code. Lines never wrap. Side by side is used
 * when it fits without hiding a half off-screen; otherwise (and for one-sided changes like a new
 * file) the code shows unified, with a note. With `file`, lines are highlighted in the context of
 * the whole file; plain text shows until highlighting is ready.
 */
export function DiffView({
  items,
  lang,
  mode,
  file,
}: {
  items: DiffItem[];
  lang: Language | null;
  mode: CodeViewMode;
  file?: FileSources | undefined;
}) {
  const container = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const lines = items.flatMap((item) => (item.kind === "line" ? [item.line] : []));
  const width = codeWidth(lines);
  // The code sits inside the code inset (at most 2.5rem on each side).
  const fits = useFitsInWidth(container, probe, splitWidth(width), 80);
  const wanted = mode === "split" && !isOneSided(lines);
  const shown: CodeViewMode = mode === "split" && !(wanted && fits) ? "unified" : mode;
  const shownItems: DiffItem[] =
    wanted && !fits
      ? [
          {
            kind: "row",
            key: "unified-note",
            tone: "note",
            content: (
              <p className="or:py-1 or:text-[11px] or:text-subtle">
                Lines too long for side by side here, so this shows unified.
              </p>
            ),
          },
          ...items,
        ]
      : items;
  return (
    <div ref={container} className="or:relative or:font-mono or:text-[12.5px] or:leading-5">
      <span ref={probe} aria-hidden className="or:invisible or:absolute or:whitespace-pre">
        0000000000
      </span>
      {lang ? (
        <Suspense fallback={<Rows items={shownItems} tokens={null} mode={shown} width={width} />}>
          <Highlighted items={shownItems} lines={lines} lang={lang} file={file} mode={shown} width={width} />
        </Suspense>
      ) : (
        <Rows items={shownItems} tokens={null} mode={shown} width={width} />
      )}
    </div>
  );
}
