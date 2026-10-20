import type { Evidence, FeedbackCheck } from "@onion-review/schema";
import { CircleCheck, CircleDashed, CircleDot, CircleX, ExternalLink } from "lucide-react";
import { AnchorView, SnippetView } from "./Code";
import { Markdown } from "./Markdown";
import { VerdictBadge } from "./Badges";
import { cx } from "../util";

const STATUS = {
  pass: { icon: CircleCheck, className: "or:text-harmless", label: "passed" },
  fail: { icon: CircleX, className: "or:text-needs", label: "failed" },
  pending: { icon: CircleDashed, className: "or:text-routine", label: "pending" },
  neutral: { icon: CircleDot, className: "or:text-subtle", label: "no result" },
} as const;

const KIND_LABEL: Record<Evidence["kind"], string> = {
  "ci-check": "CI",
  "test-run": "Test run",
  "screenshot": "Screenshot",
  "ai-review": "AI review",
  "manual-test": "Manual test",
  "other": "Other",
};

export function EvidenceItem({ evidence }: { evidence: Evidence }) {
  const status = STATUS[evidence.status];
  const Icon = status.icon;
  return (
    <li className="or:flex or:gap-2.5">
      <Icon className={cx("or:mt-0.5 or:size-4 or:shrink-0", status.className)} aria-label={status.label} />
      <div className="or:min-w-0 or:flex-1">
        <div className="or:flex or:flex-wrap or:items-baseline or:gap-x-2">
          <span className="or:font-medium">{evidence.title}</span>
          <span className="or:text-xs or:text-subtle">{KIND_LABEL[evidence.kind]}</span>
          {evidence.url && (
            <a
              href={evidence.url}
              target="_blank"
              rel="noreferrer"
              className="or:inline-flex or:items-center or:gap-0.5 or:text-xs or:text-accent or:hover:underline"
            >
              open <ExternalLink className="or:size-3" aria-hidden />
            </a>
          )}
        </div>
        {evidence.summary && <Markdown className="or:text-muted">{evidence.summary}</Markdown>}
      </div>
    </li>
  );
}

export function EvidenceList({ evidence }: { evidence: Evidence[] }) {
  return (
    <ul className="or:space-y-2.5">
      {evidence.map((e) => (
        <EvidenceItem key={e.id} evidence={e} />
      ))}
    </ul>
  );
}

/** An earlier review comment, what the code was then, and whether it was addressed. */
export function FeedbackCheckView({ check }: { check: FeedbackCheck }) {
  return (
    <div className="or:space-y-3">
      <blockquote className="or:rounded-md or:border or:border-line or:bg-sunken or:px-3 or:py-2">
        <div className="or:mb-1 or:flex or:items-center or:gap-2 or:text-xs or:text-muted">
          <span className="or:font-medium or:text-fg">{check.thread.author}</span>
          <span>{new Date(check.thread.createdAt).toLocaleString()}</span>
          <a
            href={check.thread.url}
            target="_blank"
            rel="noreferrer"
            className="or:ml-auto or:inline-flex or:items-center or:gap-0.5 or:text-accent or:hover:underline"
          >
            thread <ExternalLink className="or:size-3" aria-hidden />
          </a>
        </div>
        <Markdown>{check.thread.body}</Markdown>
      </blockquote>
      {check.thread.before && <SnippetView snippet={check.thread.before} label="The code back then" />}
      <div className="or:flex or:items-start or:gap-2">
        <VerdictBadge verdict={check.verdict} />
        <Markdown className="or:flex-1">{check.explanation}</Markdown>
      </div>
      {check.anchors.length > 0 && (
        <div className="or:space-y-1">
          <p className="or:text-xs or:font-medium or:text-muted">The code now</p>
          {check.anchors.map((anchor) => (
            <AnchorView key={`${anchor.path}:${anchor.startLine}`} anchor={anchor} showGroupLink={false} />
          ))}
        </div>
      )}
    </div>
  );
}
