import { TriangleAlert } from "lucide-react";
import { LAYER_INFO } from "../model/review-model";
import { Markdown } from "../primitives/Markdown";
import { Page } from "../primitives/Page";
import { Eyebrow, Lead, PageTitle, SectionTitle } from "../primitives/Typography";
import { EvidenceList } from "../review/Evidence";
import { GroupList } from "../review/GroupList";
import { VerdictTag } from "../review/tags";
import { useReview } from "../state/context";

/** Layer 3, first page: what the checks prove and what they don't, then every group. */
export function DetailsIntro() {
  const { model, goToQuestion } = useReview();
  const { details } = model.bundle.layers;
  const { evidence, feedbackChecks, omitted } = model.bundle;
  const questionFor = (checkId: string) =>
    model.bundle.questions.find((q) => q.kind === "feedback" && q.feedbackCheckId === checkId);
  return (
    <Page>
      <header className="or:space-y-3">
        <Eyebrow>Layer 3 of 3</Eyebrow>
        <PageTitle>{LAYER_INFO.details.title}</PageTitle>
        <Lead>{LAYER_INFO.details.purpose}</Lead>
      </header>
      <Markdown className="or:text-[15px] or:leading-relaxed">{details.explanation}</Markdown>
      <div className="or:grid or:gap-10 or:md:grid-cols-2">
        {details.blindSpots.length > 0 && (
          <section className="or:space-y-3">
            <SectionTitle>What the checks won't catch</SectionTitle>
            <ul className="or:space-y-2">
              {details.blindSpots.map((spot) => (
                <li key={spot} className="or:flex or:gap-2.5">
                  <TriangleAlert className="or:mt-0.5 or:size-4 or:shrink-0 or:text-needs-text" aria-hidden />
                  <span>{spot}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {evidence.length > 0 && (
          <section className="or:space-y-3">
            <SectionTitle>Evidence</SectionTitle>
            <EvidenceList evidence={evidence} />
          </section>
        )}
      </div>
      {feedbackChecks.length > 0 && (
        <section className="or:space-y-3">
          <SectionTitle>Earlier feedback</SectionTitle>
          <ul className="or:divide-y or:divide-line or:border-y or:border-line">
            {feedbackChecks.map((check) => {
              const question = questionFor(check.id);
              return (
                <li key={check.id}>
                  <button
                    type="button"
                    disabled={!question}
                    onClick={() => question && goToQuestion(question.id)}
                    className="or:flex or:w-full or:items-center or:gap-3 or:py-3 or:text-left or:enabled:hover:text-accent"
                  >
                    <VerdictTag verdict={check.verdict} />
                    <span className="or:min-w-0 or:flex-1 or:truncate or:text-[13px]">
                      <span className="or:font-medium">{check.thread.author}:</span>{" "}
                      {check.thread.body.replace(/[`*_]/g, "")}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <section className="or:space-y-3">
        <SectionTitle>The groups, in reading order</SectionTitle>
        <GroupList layer="details" showVisits />
      </section>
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
