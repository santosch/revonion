import { TriangleAlert } from "lucide-react";
import { LAYER_INFO } from "../model/review-model";
import { Markdown } from "../primitives/Markdown";
import { Page } from "../primitives/Page";
import { Lead, PageHeader, SectionTitle } from "../primitives/Typography";
import { Visuals } from "../review/Visuals";
import { useReview } from "../state/context";
import { plural } from "../util";

/** Layer 1, first page: why the PR exists and what it actually does. */
export function BigPictureIntro() {
  const { model } = useReview();
  const { bigPicture } = model.bundle.layers;
  const { linkedIssues } = model.bundle.pr;
  const decisions = model.questionsByLayer["big-picture"].length;
  return (
    <Page>
      <PageHeader title={LAYER_INFO["big-picture"].title}>
        <Lead>{LAYER_INFO["big-picture"].purpose}</Lead>
      </PageHeader>
      <Markdown className="or:text-[15px] or:leading-relaxed">{bigPicture.explanation}</Markdown>
      <div className="or:grid or:gap-10 or:md:grid-cols-2">
        <section className="or:space-y-2">
          <SectionTitle>What the PR says it does</SectionTitle>
          <Markdown>{bigPicture.statedIntent}</Markdown>
          {linkedIssues.length > 0 && (
            <ul className="or:space-y-1 or:pt-1 or:text-[13px]">
              {linkedIssues.map((issue) => (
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
        <section className="or:space-y-2">
          <SectionTitle>What the code actually does</SectionTitle>
          <Markdown>{bigPicture.delivered}</Markdown>
        </section>
      </div>
      {bigPicture.scopeNotes.length > 0 && (
        <section className="or:space-y-2">
          <SectionTitle>Worth noticing about the scope</SectionTitle>
          <ul className="or:space-y-2">
            {bigPicture.scopeNotes.map((note) => (
              <li key={note} className="or:flex or:gap-2.5">
                <TriangleAlert className="or:mt-0.5 or:size-4 or:shrink-0 or:text-routine-text" aria-hidden />
                <Markdown>{note}</Markdown>
              </li>
            ))}
          </ul>
        </section>
      )}
      {bigPicture.visuals.length > 0 && (
        <section className="or:space-y-4">
          <SectionTitle>Screenshots and diagrams</SectionTitle>
          <Visuals visuals={bigPicture.visuals} />
        </section>
      )}
      <p className="or:text-[13px] or:text-muted">
        {decisions > 0
          ? `Next: ${plural(decisions, "decision")} about the big picture.`
          : "No decisions on this layer."}
      </p>
    </Page>
  );
}
