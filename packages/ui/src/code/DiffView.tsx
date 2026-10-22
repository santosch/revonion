import { Fragment, Suspense, use, type CSSProperties } from "react";
import { tokenize, tokenizeDiff, type FileSources, type Token } from "../highlight/highlighter";
import { codeWidth, toSplitRows, type CodeLine } from "../model/diff";
import type { Language } from "../model/language";
import type { DiffMode } from "../model/preferences";
import { cx } from "../util";
import type { DiffItem } from "./items";
import { SCROLL_X, useLinkedScroll } from "./useLinkedScroll";

// Code is laid out as one grid: every row shares the same columns, so the two halves of a
// side-by-side diff stay aligned across the whole file. Lines never wrap. Each code column shows
// what fits and scrolls sideways, all columns together, while line numbers stay in place; the
// scrollbars stick to the bottom of the screen while the code is in view. Full-width rows (hidden
// lines, changes shown elsewhere) sit between the lines.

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

// Gutters are sized in `ch` like the code.
const NUMBER = 6;
const SIGN_WIDTH = 2;
/** Room after the longest line. */
const CODE_PADDING = 3;

// The first column also holds the code's left padding, so row colours run to the edge.
const FIRST_NUMBER = `calc(${NUMBER}ch + var(--or-code-inset))`;
const CODE = "minmax(12ch, 1fr)";

const LAYOUT: Record<CodeViewMode, { columns: string; code: number[] }> = {
  split: { columns: `${FIRST_NUMBER} ${SIGN_WIDTH}ch ${CODE} ${NUMBER}ch ${SIGN_WIDTH}ch ${CODE}`, code: [3, 6] },
  unified: { columns: `${FIRST_NUMBER} ${NUMBER}ch ${SIGN_WIDTH}ch ${CODE}`, code: [4] },
  plain: { columns: `${FIRST_NUMBER} ${CODE}`, code: [2] },
};

/** Code follows the shared sideways scroll. */
const SHIFTED: CSSProperties = { transform: `translateX(calc(var(${SCROLL_X}, 0px) * -1))` };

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
    <span className={cx("or:overflow-hidden", lineBackground(line))}>
      <code className="or:block or:w-max or:pr-[3ch] or:whitespace-pre or:[tab-size:4]" style={SHIFTED}>
        {tokens
          ? tokens.map((token) => (
              <span key={token.offset} className="or-tok" style={token.style as CSSProperties}>
                {token.content}
              </span>
            ))
          : line.text || " "}
      </code>
    </span>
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

/** A full-width row: its icon in the line-number column, its text from the next column on. */
function FullRow({ row }: { row: Extract<DiffItem, { kind: "row" }> }) {
  const className = cx(
    "or:col-span-full or:grid or:h-6 or:grid-cols-subgrid or:items-center or:bg-sunken/70 or:text-left or:font-sans or:text-xs or:text-subtle",
    row.onClick && "or:cursor-pointer or:transition-colors or:hover:bg-accent-soft/60 or:hover:text-accent"
  );
  const content = (
    <>
      <span className={cx(numberCell, "or:flex or:justify-end")}>{row.icon}</span>
      <span className="or:col-[2/-1] or:truncate">{row.content}</span>
    </>
  );
  return row.onClick ? (
    <button type="button" onClick={row.onClick} className={className}>
      {content}
    </button>
  ) : (
    <div className={className}>{content}</div>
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

interface RowsProps {
  items: DiffItem[];
  tokens: Token[][] | null;
  mode: CodeViewMode;
  width: number;
  scroll: ReturnType<typeof useLinkedScroll>;
}

function Rows({ items, tokens, mode, width, scroll }: RowsProps) {
  const layout = LAYOUT[mode];
  return (
    <div className="or:grid or:w-full" style={{ gridTemplateColumns: layout.columns }}>
      {runs(items).map((run) => {
        if (run.kind === "row") return <FullRow key={run.key} row={run} />;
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
      {layout.code.map((column) => (
        <div
          key={column}
          ref={scroll.scroller}
          onScroll={(event) => scroll.scrollTo(event.currentTarget.scrollLeft)}
          style={{ gridColumn: column }}
          className="or:sticky or:bottom-0 or:z-10 or:overflow-x-auto or:bg-surface or:[scrollbar-color:var(--orv-line-strong)_transparent] or:[scrollbar-width:thin]"
        >
          <div aria-hidden className="or:h-px" style={{ width: `${width + CODE_PADDING}ch` }} />
        </div>
      ))}
    </div>
  );
}

function Highlighted({
  lines,
  lang,
  file,
  ...rows
}: Omit<RowsProps, "tokens"> & { lines: CodeLine[]; lang: Language; file: FileSources | undefined }) {
  const tokens = use(file ? tokenizeDiff(file, lines, lang) : tokenize(lines.map((l) => l.text).join("\n"), lang));
  return <Rows {...rows} tokens={tokens} />;
}

/** Side by side only helps when there are two sides: a new or deleted file reads better in one column. */
const isOneSided = (lines: CodeLine[]) => lines.every((l) => l.kind === "add") || lines.every((l) => l.kind === "del");

/**
 * Code as a side-by-side or unified diff, or as plain code. Lines never wrap: code that's wider
 * than its column scrolls sideways, both halves of a side-by-side diff together. One-sided changes
 * (like a new file) show in one column. With `file`, lines are highlighted in the context of the
 * whole file; plain text shows until highlighting is ready.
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
  const scroll = useLinkedScroll();
  const lines = items.flatMap((item) => (item.kind === "line" ? [item.line] : []));
  const width = codeWidth(lines);
  const shown: CodeViewMode = mode === "split" && isOneSided(lines) ? "unified" : mode;
  const rows = { items, mode: shown, width, scroll };
  return (
    <div ref={scroll.view} className="or:font-mono or:text-[12.5px] or:leading-5">
      {lang ? (
        <Suspense fallback={<Rows {...rows} tokens={null} />}>
          <Highlighted {...rows} lines={lines} lang={lang} file={file} />
        </Suspense>
      ) : (
        <Rows {...rows} tokens={null} />
      )}
    </div>
  );
}
