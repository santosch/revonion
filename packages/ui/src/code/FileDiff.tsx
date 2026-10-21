import type { FileChange, Hunk } from "@onion-review/schema";
import { parsePatch } from "../model/diff";
import { languageFor } from "../model/language";
import type { DiffMode } from "../model/preferences";
import { CodeBlock } from "./CodeBlock";
import { DiffView } from "./DiffView";
import { cx } from "../util";
import { PAGE_INSET } from "../primitives/layout";

const STATUS: Partial<Record<FileChange["status"], string>> = {
  added: "new file",
  deleted: "deleted",
  renamed: "moved",
  copied: "copied",
};

const range = (hunk: Hunk) =>
  hunk.newLines <= 1 ? `line ${hunk.newStart}` : `lines ${hunk.newStart}–${hunk.newStart + hunk.newLines - 1}`;

/** One file of a change: its hunks, separated by where they are in the file. */
export function FileDiff({ file, hunks, mode }: { file: FileChange; hunks: Hunk[]; mode: DiffMode }) {
  const lang = languageFor(file.path, file.language);
  return (
    <CodeBlock
      title={file.previousPath ? `${file.previousPath} → ${file.path}` : file.path}
      meta={STATUS[file.status]}
      action={
        <span className="or:font-mono">
          <span className="or:text-add">+{file.additions}</span> <span className="or:text-del">−{file.deletions}</span>
        </span>
      }
    >
      {hunks.length === 0 && (
        <p className={cx("or:py-2.5 or:text-xs or:text-muted", PAGE_INSET)}>
          {file.binary
            ? "Binary file, not shown."
            : file.status === "renamed" && file.additions + file.deletions === 0
              ? "Moved without content changes."
              : "Not shown here: too large to include."}
        </p>
      )}
      {hunks.map((hunk, i) => (
        <section key={hunk.id} aria-label={range(hunk)}>
          {(i > 0 || hunk.newStart > 1) && (
            <p
              className={cx(
                "or:border-b or:border-line or:bg-sunken/60 or:py-1 or:text-[11px] or:text-subtle",
                PAGE_INSET,
                i > 0 && "or:border-t"
              )}
            >
              {range(hunk)}
            </p>
          )}
          <DiffView lines={parsePatch(hunk)} lang={lang} mode={mode} file={file} />
        </section>
      ))}
    </CodeBlock>
  );
}
