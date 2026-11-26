import type { Evidence, Mismatch } from "@revonion/schema";
import { descriptionMarkdown } from "../model/description";
import { ChevronRight, CircleCheck, CircleDot, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { GitHubTag } from "../code/GitHubThread";
import { Card, CardBody, CardItem } from "../primitives/Card";
import { Comment } from "../primitives/Comment";
import { Markdown } from "../primitives/Markdown";
import { Page } from "../primitives/Page";
import { PageHeader, SectionTitle } from "../primitives/Typography";
import { RowButton, RowList } from "../primitives/RowList";
import { EvidenceList } from "../review/Evidence";
import { PrConversation } from "../review/PrConversation";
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
    <section className="rv:space-y-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="rv:flex rv:items-center rv:gap-2 rv:text-[13px] rv:transition-colors rv:hover:text-accent"
      >
        <ChevronRight
          className={cx("rv:size-3.5 rv:text-subtle rv:transition-transform", open && "rv:rotate-90")}
          aria-hidden
        />
        <span className="rv:font-medium">{plural(evidence.length, "check")}:</span>
        <span className={count("fail") > 0 ? "rv:text-needs-text" : "rv:text-muted"}>{parts.join(", ")}</span>
      </button>
      {open && <EvidenceList evidence={evidence} />}
    </section>
  );
}

/** The first page: what the PR is, in its author's words, and where the code tells another story. */
export function BigPicturePage() {
  const { model, goToGroup, goToQuestion, github } = useReview();
  const { bundle } = model;
  const { bigPicture } = bundle.layers;
  const { pr, evidence, feedbackChecks, omitted } = bundle;
  const description = descriptionMarkdown(bundle).trim();
  // The author as GitHub shows them (with their avatar) once it's been asked.
  const author = github.review?.pr?.author ?? { login: pr.author, avatarUrl: "" };
  const diagrams = bigPicture.visuals.filter((v) => v.kind !== "screenshot");
  const questionFor = (checkId: string) =>
    bundle.questions.find((q) => q.kind === "feedback" && q.feedbackCheckId === checkId);

  return (
    <Page>
      <PageHeader title={pr.title}>
        <Markdown className="rv:text-[15px] rv:leading-relaxed">{bigPicture.explanation}</Markdown>
      </PageHeader>

      <section className="rv:space-y-2">
        <SectionTitle>Description and code</SectionTitle>
        {bigPicture.mismatches.length === 0 ? (
          <p className="rv:flex rv:gap-2.5">
            <CircleCheck className="rv:mt-0.5 rv:size-4 rv:shrink-0 rv:text-approve-text" aria-hidden />
            The code does what the description says.
          </p>
        ) : (
          <ul className="rv:space-y-3">
            {bigPicture.mismatches.map((mismatch) => (
              <li key={mismatch.text} className="rv:flex rv:gap-2.5">
                <TriangleAlert className="rv:mt-0.5 rv:size-4 rv:shrink-0 rv:text-routine-text" aria-hidden />
                <div className="rv:min-w-0 rv:space-y-0.5">
                  <p className="rv:text-xs rv:font-medium rv:text-routine-text">{MISMATCH_LABEL[mismatch.kind]}</p>
                  <Markdown>{mismatch.text}</Markdown>
                  {mismatch.groupIds.length > 0 && (
                    <p className="rv:flex rv:flex-wrap rv:gap-x-3 rv:text-[13px]">
                      {mismatch.groupIds.map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => goToGroup(id)}
                          className="rv:text-accent rv:transition-colors rv:hover:underline"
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

      {/* The description as the author's first comment, with the issues it links. */}
      <section className="rv:space-y-3">
        <SectionTitle>The description</SectionTitle>
        <Card>
          <CardItem as="div">
            <CardBody>
              <Comment author={author} name={author.login} url={pr.url} tags={<GitHubTag>Author</GitHubTag>}>
                {description ? (
                  <Markdown from="others" className="rv:text-[13.5px] rv:leading-relaxed">
                    {description}
                  </Markdown>
                ) : (
                  <p className="rv:text-[13.5px] rv:text-muted">The PR has no description.</p>
                )}
              </Comment>
            </CardBody>
          </CardItem>
          {pr.linkedIssues.length > 0 && (
            <CardItem as="div">
              <CardBody className="rv:py-3">
                <ul className="rv:space-y-1 rv:text-[13px]">
                  {pr.linkedIssues.map((issue) => (
                    <li key={issue.number} className="rv:flex rv:items-center rv:gap-2">
                      <CircleDot className="rv:size-3.5 rv:shrink-0 rv:text-muted" aria-hidden />
                      <a
                        href={issue.url}
                        target="_blank"
                        rel="noreferrer"
                        className="rv:min-w-0 rv:truncate rv:text-accent rv:transition-colors rv:hover:underline"
                      >
                        #{issue.number} {issue.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </CardBody>
            </CardItem>
          )}
        </Card>
      </section>

      <PrConversation github={github} />

      {diagrams.length > 0 && <Visuals visuals={diagrams} />}

      {evidence.length > 0 && <ChecksLine evidence={evidence} />}

      {feedbackChecks.length > 0 && (
        <section className="rv:space-y-3">
          <SectionTitle>Earlier feedback</SectionTitle>
          <RowList>
            {feedbackChecks.map((check) => {
              const question = questionFor(check.id);
              return (
                <RowButton
                  key={check.id}
                  disabled={!question}
                  onClick={() => question && goToQuestion(question.id)}
                  className="rv:gap-3 rv:py-3"
                >
                  <VerdictTag verdict={check.verdict} />
                  <span className="rv:min-w-0 rv:flex-1 rv:truncate rv:text-[13px]">
                    <span className="rv:font-medium">{check.thread.author}:</span>{" "}
                    {check.thread.body.replace(/[`*_]/g, "")}
                  </span>
                </RowButton>
              );
            })}
          </RowList>
        </section>
      )}

      {omitted.length > 0 && (
        <section className="rv:space-y-2">
          <SectionTitle>Not analysed</SectionTitle>
          <ul className="rv:space-y-1 rv:text-[13px] rv:text-muted">
            {omitted.map((file) => (
              <li key={file.path}>
                <span className="rv:font-mono">{file.path}</span> · {file.reason.replaceAll("-", " ")}
                {file.detail && ` · ${file.detail}`}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}
