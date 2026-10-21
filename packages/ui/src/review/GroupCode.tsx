import type { Group } from "@onion-review/schema";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { FileDiff } from "../code/FileDiff";
import { groupFiles, groupStats } from "../model/review-model";
import { SectionTitle } from "../primitives/Typography";
import { useReview } from "../state/context";
import { cx, plural } from "../util";

/**
 * All of a group's code. Where decisions above already show the lines that matter, it starts
 * collapsed, so the page stays about the decisions.
 */
export function GroupCode({ group, collapsed }: { group: Group; collapsed: boolean }) {
  const { model, diffMode } = useReview();
  const [open, setOpen] = useState(!collapsed);
  const files = groupFiles(model, group);
  const stats = groupStats(model, group);
  const summary = `${plural(files.length, "file")}, +${stats.additions} −${stats.deletions}`;
  return (
    <section className="or:space-y-4 or:border-t or:border-line or:pt-8">
      {collapsed ? (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="or:flex or:items-center or:gap-2 or:text-sm or:font-semibold or:hover:text-accent"
        >
          <ChevronRight
            className={cx("or:size-4 or:text-subtle or:transition-transform", open && "or:rotate-90")}
            aria-hidden
          />
          All the code <span className="or:font-normal or:text-muted">({summary})</span>
        </button>
      ) : (
        <SectionTitle>
          The code <span className="or:font-normal or:text-muted">({summary})</span>
        </SectionTitle>
      )}
      {open && files.map(({ file, hunks }) => <FileDiff key={file.path} file={file} hunks={hunks} mode={diffMode} />)}
    </section>
  );
}
