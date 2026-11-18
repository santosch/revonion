import { startTransition, useEffect, useState, type ReactElement } from "react";

// A long file is thousands of rows. Rendering them all at once blocks the page for a second, so a
// code view goes in blocks of rows: the first blocks show at once, the others fill in one per task
// right after, without blocking. The browser lays out and paints a block only while it's on
// screen. Columns don't depend on content, so every block lines up with the others.

/** Rows per block, and the height of a line (`leading-5`). */
const BLOCK_ROWS = 100;
const LINE_PX = 20;
/** Blocks per view that show at once: more than a screen's worth. */
const EAGER_BLOCKS = 2;

const pending: (() => void)[] = [];
let draining = false;

/** Runs `show` in a task of its own, after the ones asked for before; returns how to call it off. */
function inTurn(show: () => void): () => void {
  pending.push(show);
  if (!draining) {
    draining = true;
    const drain = () => {
      pending.shift()?.();
      if (pending.length > 0) setTimeout(drain, 0);
      else draining = false;
    };
    setTimeout(drain, 0);
  }
  return () => {
    const index = pending.indexOf(show);
    if (index >= 0) pending.splice(index, 1);
  };
}

/**
 * A code view's rows (each with a key), in blocks; `columns` are the view's grid columns. Blocks
 * are keyed by their place, so a row added above (a comment, a conversation) doesn't remount the
 * blocks below it and lose what they show, such as a reply being written.
 */
export function RowBlocks({ rows, columns }: { rows: ReactElement[]; columns: string }) {
  return Array.from({ length: Math.ceil(rows.length / BLOCK_ROWS) }, (_, index) => {
    const block = rows.slice(index * BLOCK_ROWS, (index + 1) * BLOCK_ROWS);
    // oxlint-disable-next-line react-x/no-array-index-key -- a block is its place in the view
    return <RowBlock key={index} rows={block} index={index} columns={columns} />;
  });
}

/** One block of rows; `index` is its place in the view. */
function RowBlock({ rows, index, columns }: { rows: ReactElement[]; index: number; columns: string }) {
  const [shown, setShown] = useState(index < EAGER_BLOCKS);
  useEffect(() => (shown ? undefined : inTurn(() => startTransition(() => setShown(true)))), [shown]);
  const height = `${rows.length * LINE_PX}px`;
  return (
    <div
      className="rv:col-span-full rv:grid rv:[content-visibility:auto]"
      style={{
        gridTemplateColumns: columns,
        containIntrinsicSize: `auto ${height}`,
        // Until its rows are there, a block holds their place.
        ...(shown ? {} : { height }),
      }}
    >
      {shown && rows}
    </div>
  );
}
