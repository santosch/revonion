import type { Group, OutlineEntry } from "@onion-review/schema";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { cx } from "../util";
import { AnchorExcerpt } from "./AnchorExcerpt";

const KIND_LABEL: Record<OutlineEntry["kind"], string> = {
  module: "module",
  class: "class",
  interface: "interface",
  type: "type",
  function: "function",
  method: "method",
  component: "component",
  route: "route",
  table: "table",
  config: "config",
  other: "",
};

const CHANGE_CLASS: Record<OutlineEntry["change"], string> = {
  added: "or:text-add",
  modified: "or:text-muted",
  removed: "or:text-del or:line-through",
};

function OutlineRow({ entry }: { entry: OutlineEntry }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="or:flex or:w-full or:items-baseline or:gap-3 or:py-2.5 or:text-left or:transition-colors or:hover:text-accent"
      >
        <ChevronRight
          className={cx(
            "or:size-3.5 or:shrink-0 or:self-center or:text-subtle or:transition-transform",
            open && "or:rotate-90"
          )}
          aria-hidden
        />
        <span className="or:w-20 or:shrink-0 or:text-xs or:text-subtle">{KIND_LABEL[entry.kind]}</span>
        <span className="or:min-w-0 or:flex-1 or:font-mono or:text-[13px]">
          <span className={cx("or:font-semibold", CHANGE_CLASS[entry.change])}>{entry.name}</span>
          {entry.signature && <span className="or:ml-2 or:text-muted">{entry.signature}</span>}
        </span>
        <span className={cx("or:shrink-0 or:text-xs", CHANGE_CLASS[entry.change])}>{entry.change}</span>
      </button>
      {open && (
        <div className="or:pb-3">
          <AnchorExcerpt anchor={entry.anchor} />
        </div>
      )}
    </li>
  );
}

/** Layer 2: the shape of a group, bodies collapsed. Each entry opens the code it stands for. */
export function GroupOutline({ group }: { group: Group }) {
  if (group.outline.length === 0)
    return <p className="or:text-[13px] or:text-muted">No structural changes in this group.</p>;
  return (
    <ul className="or:divide-y or:divide-line or:border-y or:border-line">
      {group.outline.map((entry) => (
        <OutlineRow key={`${entry.anchor.path}:${entry.anchor.startLine}:${entry.kind}:${entry.name}`} entry={entry} />
      ))}
    </ul>
  );
}
