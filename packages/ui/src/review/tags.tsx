import type { FeedbackCheck, Group, Question } from "@onion-review/schema";
import { Dot, Tag, type Tone } from "../primitives/Tag";
import { KIND_ICON } from "./kind-icons";

const TRIAGE: Record<Group["triage"]["level"], { tone: Tone; label: string }> = {
  "verified-harmless": { tone: "harmless", label: "Harmless · proven" },
  "routine": { tone: "routine", label: "Routine" },
  "needs-you": { tone: "needs", label: "Needs you" },
};

export function TriageTag({ triage }: { triage: Group["triage"] }) {
  const { tone, label } = TRIAGE[triage.level];
  return (
    <Tag tone={tone} title={triage.reason}>
      {label}
    </Tag>
  );
}

export function TriageDot({ triage }: { triage: Group["triage"] }) {
  const { tone, label } = TRIAGE[triage.level];
  return <Dot tone={tone} label={label} />;
}

const KIND_LABEL: Record<Question["kind"], string> = {
  scope: "Scope",
  risk: "Risk",
  pattern: "Pattern",
  atypical: "Atypical",
  evidence: "Evidence",
  feedback: "Earlier feedback",
};

export function KindTag({ question }: { question: Question }) {
  const Icon = KIND_ICON[question.kind];
  return (
    <Tag tone={question.kind === "risk" ? "needs" : "neutral"}>
      <Icon className="or:size-3.5" aria-hidden />
      {KIND_LABEL[question.kind]}
      {question.kind === "risk" && ` · ${question.category.replaceAll("-", " ")}`}
    </Tag>
  );
}

export function SinceTag({
  since,
  previousRound,
}: {
  since: Group["sinceLastRound"];
  previousRound: number | undefined;
}) {
  if (!since || since === "unchanged") return null;
  return (
    <Tag
      tone={since === "new" ? "accent" : "routine"}
      title={previousRound ? `Compared with round ${previousRound}` : undefined}
    >
      {since === "new" ? "New" : "Changed"} since round {previousRound ?? "before"}
    </Tag>
  );
}

const VERDICTS: Record<FeedbackCheck["verdict"], { tone: Tone; label: string }> = {
  "addressed": { tone: "harmless", label: "Addressed" },
  "partially-addressed": { tone: "routine", label: "Partially addressed" },
  "not-addressed": { tone: "needs", label: "Not addressed" },
  "addressed-differently": { tone: "needs", label: "Addressed differently" },
  "unclear": { tone: "neutral", label: "Unclear" },
};

export function VerdictTag({ verdict }: { verdict: FeedbackCheck["verdict"] }) {
  const { tone, label } = VERDICTS[verdict];
  return <Tag tone={tone}>{label}</Tag>;
}
