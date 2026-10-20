import type { FeedbackCheck, Group, Question } from "@onion-review/schema";
import {
  Fingerprint,
  FlaskConical,
  MessageSquareReply,
  Shapes,
  ShieldAlert,
  Target,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "../util";

type Tone = "harmless" | "routine" | "needs" | "accent" | "neutral";

const TONES: Record<Tone, string> = {
  harmless: "or:bg-harmless-soft or:text-harmless",
  routine: "or:bg-routine-soft or:text-routine",
  needs: "or:bg-needs-soft or:text-needs",
  accent: "or:bg-accent-soft or:text-accent",
  neutral: "or:bg-sunken or:text-muted",
};

export function Pill({ tone, children, title }: { tone: Tone; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={cx(
        "or:inline-flex or:shrink-0 or:items-center or:gap-1 or:rounded-full or:px-2 or:py-0.5 or:text-xs or:font-medium or:whitespace-nowrap",
        TONES[tone]
      )}
    >
      {children}
    </span>
  );
}

const TRIAGE: Record<Group["triage"]["level"], { tone: Tone; label: string; dot: string }> = {
  "verified-harmless": { tone: "harmless", label: "Harmless · verified", dot: "or:bg-harmless" },
  "routine": { tone: "routine", label: "Routine · AI judgment", dot: "or:bg-routine" },
  "needs-you": { tone: "needs", label: "Needs you", dot: "or:bg-needs" },
};

export function TriageBadge({ triage }: { triage: Group["triage"] }) {
  const info = TRIAGE[triage.level];
  return (
    <Pill tone={info.tone} title={triage.reason}>
      <span className={cx("or:size-1.5 or:rounded-full", info.dot)} />
      {info.label}
    </Pill>
  );
}

export function TriageDot({ triage }: { triage: Group["triage"] }) {
  const info = TRIAGE[triage.level];
  return (
    <span
      title={info.label}
      aria-label={info.label}
      className={cx("or:inline-block or:size-2 or:shrink-0 or:rounded-full", info.dot)}
    />
  );
}

const KINDS: Record<Question["kind"], { icon: LucideIcon; label: string; tone: Tone }> = {
  scope: { icon: Target, label: "Scope", tone: "accent" },
  risk: { icon: ShieldAlert, label: "Risk", tone: "needs" },
  pattern: { icon: Shapes, label: "Pattern", tone: "accent" },
  atypical: { icon: Fingerprint, label: "Atypical", tone: "routine" },
  evidence: { icon: FlaskConical, label: "Evidence", tone: "accent" },
  feedback: { icon: MessageSquareReply, label: "Earlier feedback", tone: "accent" },
};

export function KindBadge({ question }: { question: Question }) {
  const { icon: Icon, label, tone } = KINDS[question.kind];
  const detail = question.kind === "risk" ? ` · ${question.category.replace("-", " ")}` : "";
  return (
    <Pill tone={tone}>
      <Icon className="or:size-3.5" aria-hidden />
      {label}
      {detail}
    </Pill>
  );
}

export function SinceBadge({ since, previousRound }: { since: Group["sinceLastRound"]; previousRound?: number }) {
  if (!since) return null;
  const label = { new: "new", changed: "changed", unchanged: "unchanged" }[since];
  return (
    <Pill
      tone={since === "unchanged" ? "neutral" : since === "new" ? "accent" : "routine"}
      title={previousRound ? `Compared with round ${previousRound}` : undefined}
    >
      {label} since round {previousRound ?? "before"}
    </Pill>
  );
}

const VERDICTS: Record<FeedbackCheck["verdict"], { tone: Tone; label: string }> = {
  "addressed": { tone: "harmless", label: "Addressed" },
  "partially-addressed": { tone: "routine", label: "Partially addressed" },
  "not-addressed": { tone: "needs", label: "Not addressed" },
  "addressed-differently": { tone: "needs", label: "Addressed differently" },
  "unclear": { tone: "neutral", label: "Unclear" },
};

export function VerdictBadge({ verdict }: { verdict: FeedbackCheck["verdict"] }) {
  const { tone, label } = VERDICTS[verdict];
  return <Pill tone={tone}>{label}</Pill>;
}
