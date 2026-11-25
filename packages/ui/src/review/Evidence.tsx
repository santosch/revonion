import type { Evidence, FeedbackCheck } from "@revonion/schema";
import { CircleCheck, CircleDashed, CircleDot, CircleX, ExternalLink } from "lucide-react";
import { SnippetBlock } from "../code/SnippetBlock";
import { CodeSection } from "../primitives/CodeSection";
import { Markdown } from "../primitives/Markdown";
import { cx } from "../util";
import { AnchorExcerpt } from "./AnchorExcerpt";
import { VerdictTag } from "./tags";

const STATUS = {
  pass: { icon: CircleCheck, className: "rv:text-approve-text", label: "passed" },
  fail: { icon: CircleX, className: "rv:text-needs-text", label: "failed" },
  pending: { icon: CircleDashed, className: "rv:text-muted", label: "pending" },
  neutral: { icon: CircleDot, className: "rv:text-subtle", label: "no result" },
} as const;

/** CI checks, test runs and reviews, one line each. */
export function EvidenceList({ evidence }: { evidence: Evidence[] }) {
  return (
    <ul className="rv:space-y-2.5">
      {evidence.map((item) => {
        const status = STATUS[item.status];
        const Icon = status.icon;
        return (
          <li key={item.id} className="rv:flex rv:gap-2.5">
            <Icon className={cx("rv:mt-0.5 rv:size-4 rv:shrink-0", status.className)} aria-label={status.label} />
            <div className="rv:min-w-0">
              <div className="rv:flex rv:flex-wrap rv:items-baseline rv:gap-x-2">
                <span className="rv:font-medium">{item.title}</span>
                {item.url && (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="rv:inline-flex rv:items-center rv:gap-0.5 rv:text-xs rv:text-accent rv:transition-colors rv:hover:underline"
                  >
                    open <ExternalLink className="rv:size-3" aria-hidden />
                  </a>
                )}
              </div>
              {item.summary && <Markdown className="rv:text-[13px] rv:text-muted">{item.summary}</Markdown>}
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
    <div className="rv:space-y-4">
      <blockquote className="rv:space-y-1 rv:border-l-2 rv:border-line-strong rv:pl-4">
        <p className="rv:flex rv:items-center rv:gap-2 rv:text-xs rv:text-muted">
          <span className="rv:font-medium rv:text-fg">{check.thread.author}</span>
          <span>{new Date(check.thread.createdAt).toLocaleDateString()}</span>
          <a
            href={check.thread.url}
            target="_blank"
            rel="noreferrer"
            className="rv:inline-flex rv:items-center rv:gap-0.5 rv:text-accent rv:transition-colors rv:hover:underline"
          >
            thread <ExternalLink className="rv:size-3" aria-hidden />
          </a>
        </p>
        <Markdown>{check.thread.body}</Markdown>
      </blockquote>
      {check.thread.before && (
        <CodeSection label={<p className="rv:text-xs rv:text-muted">The code back then</p>}>
          <SnippetBlock snippet={check.thread.before} commentable={false} />
        </CodeSection>
      )}
      <div className="rv:flex rv:items-start rv:gap-3">
        <VerdictTag verdict={check.verdict} />
        <Markdown className="rv:min-w-0 rv:flex-1">{check.explanation}</Markdown>
      </div>
      {check.anchors.length > 0 && (
        <CodeSection label={<p className="rv:text-xs rv:text-muted">The code now</p>}>
          <div className="rv:flex rv:flex-col rv:gap-4">
            {check.anchors.map((anchor) => (
              <AnchorExcerpt key={`${anchor.path}:${anchor.startLine}`} anchor={anchor} />
            ))}
          </div>
        </CodeSection>
      )}
    </div>
  );
}
