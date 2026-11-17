import type { Evidence, Mismatch } from "@revonion/schema";
import { descriptionMarkdown } from "../model/description";
import { ChevronRight, CircleCheck, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Markdown } from "../primitives/Markdown";
import { Page } from "../primitives/Page";
import { PageHeader, SectionTitle } from "../primitives/Typography";
import { RowButton, RowList } from "../primitives/RowList";
import { EvidenceList } from "../review/Evidence";
import { VerdictTag } from "../review/tags";
import { Visuals } from "../review/Visuals";
import { useReview } from "../state/context";
import { cx, plural } from "../util";

const MISMATCH_LABEL: Record<Mismatch["kind"], string> = {
  unstated: "Not in the description",
  missing: "Described, but not in the code",
  different: "Done differently than described",
};

/** CI in one line; its checks open below it. */
function ChecksLine({ evidence }: { evidence: Evidence[] }) {
  const [open, setOpen] = useState(false);
  const count = (status: Evidence["status"]) => evidence.filter((e) => e.status === status).length;
  const parts = [
    count("pass") > 0 && `${count("pass")} passed`,
    count("fail") > 0 && `${count("fail")} failed`,
    count("pending") > 0 && `${count("pending")} pending`,
    count("neutral") > 0 && `${count("neutral")} without result`,
  ].filter(Boolean);
  return (
    <section className="or:space-y-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="or:flex or:items-center or:gap-2 or:text-[13px] or:transition-colors or:hover:text-accent"
      >
        <ChevronRight
          className={cx("or:size-3.5 or:text-subtle or:transition-transform", open && "or:rotate-90")}
          aria-hidden
        />
        <span className="or:font-medium">{plural(evidence.length, "check")}:</span>
        <span className={count("fail") > 0 ? "or:text-needs-text" : "or:text-muted"}>{parts.join(", ")}</span>
      </button>
      {open && <EvidenceList evidence={evidence} />}
    </section>
  );
}

/** The first page: what the PR is, in its author's words, and where the code tells another story. */
export function BigPicturePage() {
  const { model, goToGroup, goToQuestion } = useReview();
  const { bundle } = model;
  const { bigPicture } = bundle.layers;
  const { pr, evidence, feedbackChecks, omitted } = bundle;
  const description = descriptionMarkdown(bundle).trim();
  const diagrams = bigPicture.visuals.filter((v) => v.kind !== "screenshot");
  const questionFor = (checkId: string) =>
    bundle.questions.find((q) => q.kind === "feedback" && q.feedbackCheckId === checkId);

  return (
    <Page>
      <PageHeader title={pr.title}>
        <Markdown className="or:text-[15px] or:leading-relaxed">{bigPicture.explanation}</Markdown>
      </PageHeader>

      <section className="or:space-y-2">
        <SectionTitle>Description and code</SectionTitle>
        {bigPicture.mismatches.length === 0 ? (
          <p className="or:flex or:gap-2.5">
            <CircleCheck className="or:mt-0.5 or:size-4 or:shrink-0 or:text-approve-text" aria-hidden />
            The code does what the description says.
          </p>
        ) : (
          <ul className="or:space-y-3">
            {bigPicture.mismatches.map((mismatch) => (
              <li key={mismatch.text} className="or:flex or:gap-2.5">
                <TriangleAlert className="or:mt-0.5 or:size-4 or:shrink-0 or:text-routine-text" aria-hidden />
                <div className="or:min-w-0 or:space-y-0.5">
                  <p className="or:text-xs or:font-medium or:text-routine-text">{MISMATCH_LABEL[mismatch.kind]}</p>
                  <Markdown>{mismatch.text}</Markdown>
                  {mismatch.groupIds.length > 0 && (
                    <p className="or:flex or:flex-wrap or:gap-x-3 or:text-[13px]">
                      {mismatch.groupIds.map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => goToGroup(id)}
                          className="or:text-accent or:transition-colors or:hover:underline"
                        >
                          {model.groupById.get(id)?.title ?? id}
                        </button>
                      ))}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="or:space-y-3">
        <SectionTitle>
          The description <span className="or:font-normal or:text-muted">by {pr.author}</span>
        </SectionTitle>
        {description ? (
          <Markdown className="or:border-l-2 or:border-line-strong or:pl-4">{description}</Markdown>
        ) : (
          <p className="or:text-muted">The PR has no description.</p>
        )}
        {pr.linkedIssues.length > 0 && (
          <ul className="or:space-y-1 or:text-[13px]">
            {pr.linkedIssues.map((issue) => (
              <li key={issue.number}>
                <a
                  href={issue.url}
                  target="_blank"
                  rel="noreferrer"
                  className="or:text-accent or:transition-colors or:hover:underline"
                >
                  #{issue.number} {issue.title}
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      {diagrams.length > 0 && <Visuals visuals={diagrams} />}

      {evidence.length > 0 && <ChecksLine evidence={evidence} />}

      {feedbackChecks.length > 0 && (
        <section className="or:space-y-3">
          <SectionTitle>Earlier feedback</SectionTitle>
          <RowList>
            {feedbackChecks.map((check) => {
              const question = questionFor(check.id);
              return (
                <RowButton
                  key={check.id}
                  disabled={!question}
                  onClick={() => question && goToQuestion(question.id)}
                  className="or:gap-3 or:py-3"
                >
                  <VerdictTag verdict={check.verdict} />
                  <span className="or:min-w-0 or:flex-1 or:truncate or:text-[13px]">
                    <span className="or:font-medium">{check.thread.author}:</span>{" "}
                    {check.thread.body.replace(/[`*_]/g, "")}
                  </span>
                </RowButton>
              );
            })}
          </RowList>
        </section>
      )}

      {omitted.length > 0 && (
        <section className="or:space-y-2">
          <SectionTitle>Not analysed</SectionTitle>
          <ul className="or:space-y-1 or:text-[13px] or:text-muted">
            {omitted.map((file) => (
              <li key={file.path}>
                <span className="or:font-mono">{file.path}</span> · {file.reason.replaceAll("-", " ")}
                {file.detail && ` · ${file.detail}`}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}
