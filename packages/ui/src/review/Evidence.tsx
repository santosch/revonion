import type { Evidence, FeedbackCheck } from "@onion-review/schema";
import { CircleCheck, CircleDashed, CircleDot, CircleX, ExternalLink } from "lucide-react";
import { SnippetBlock } from "../code/SnippetBlock";
import { Markdown } from "../primitives/Markdown";
import { cx } from "../util";
import { AnchorExcerpt } from "./AnchorExcerpt";
import { VerdictTag } from "./tags";

const STATUS = {
  pass: { icon: CircleCheck, className: "or:text-approve-text", label: "passed" },
  fail: { icon: CircleX, className: "or:text-needs-text", label: "failed" },
  pending: { icon: CircleDashed, className: "or:text-muted", label: "pending" },
  neutral: { icon: CircleDot, className: "or:text-subtle", label: "no result" },
} as const;

/** CI checks, test runs and reviews, one line each. */
export function EvidenceList({ evidence }: { evidence: Evidence[] }) {
  return (
    <ul className="or:space-y-2.5">
      {evidence.map((item) => {
        const status = STATUS[item.status];
        const Icon = status.icon;
        return (
          <li key={item.id} className="or:flex or:gap-2.5">
            <Icon className={cx("or:mt-0.5 or:size-4 or:shrink-0", status.className)} aria-label={status.label} />
            <div className="or:min-w-0">
              <div className="or:flex or:flex-wrap or:items-baseline or:gap-x-2">
                <span className="or:font-medium">{item.title}</span>
                {item.url && (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="or:inline-flex or:items-center or:gap-0.5 or:text-xs or:text-accent or:transition-colors or:hover:underline"
                  >
                    open <ExternalLink className="or:size-3" aria-hidden />
                  </a>
                )}
              </div>
              {item.summary && <Markdown className="or:text-[13px] or:text-muted">{item.summary}</Markdown>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** An earlier review comment, the code it was about then and now, and whether it was addressed. */
export function FeedbackCheckView({ check }: { check: FeedbackCheck }) {
  return (
    <div className="or:space-y-4">
      <blockquote className="or:space-y-1 or:border-l-2 or:border-line-strong or:pl-4">
        <p className="or:flex or:items-center or:gap-2 or:text-xs or:text-muted">
          <span className="or:font-medium or:text-fg">{check.thread.author}</span>
          <span>{new Date(check.thread.createdAt).toLocaleDateString()}</span>
          <a
            href={check.thread.url}
            target="_blank"
            rel="noreferrer"
            className="or:inline-flex or:items-center or:gap-0.5 or:text-accent or:transition-colors or:hover:underline"
          >
            thread <ExternalLink className="or:size-3" aria-hidden />
          </a>
        </p>
        <Markdown>{check.thread.body}</Markdown>
      </blockquote>
      {check.thread.before && (
        <div className="or:space-y-1.5">
          <p className="or:text-xs or:text-muted">The code back then</p>
          <SnippetBlock snippet={check.thread.before} commentable={false} />
        </div>
      )}
      <div className="or:flex or:items-start or:gap-3">
        <VerdictTag verdict={check.verdict} />
        <Markdown className="or:min-w-0 or:flex-1">{check.explanation}</Markdown>
      </div>
      {check.anchors.length > 0 && (
        <div className="or:space-y-1.5">
          <p className="or:text-xs or:text-muted">The code now</p>
          {check.anchors.map((anchor) => (
            <AnchorExcerpt key={`${anchor.path}:${anchor.startLine}`} anchor={anchor} />
          ))}
        </div>
      )}
    </div>
  );
}
