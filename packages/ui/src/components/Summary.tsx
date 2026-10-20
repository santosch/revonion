import { Check, Copy, Download, OctagonX } from "lucide-react";
import { useEffect, useState } from "react";
import { useReview } from "../context";
import { findAnswer, groupVisit, isAnswered, layerStatus, progress } from "../model/answers";
import { answersToMarkdown } from "../model/markdown-export";
import { LAYER_INFO, LAYERS } from "../model/review-model";
import { cx, plural } from "../util";
import { TriageDot } from "./Badges";
import { SectionTitle } from "./Layers";

function Stat({ label, value, total }: { label: string; value: number; total: number }) {
  const complete = total > 0 && value === total;
  return (
    <div className="or:rounded-lg or:border or:border-line or:bg-surface or:p-4">
      <p className="or:text-xs or:text-muted">{label}</p>
      <p className={cx("or:text-2xl or:font-semibold or:tabular-nums", complete && "or:text-harmless")}>
        {value}
        <span className="or:text-base or:font-normal or:text-subtle"> / {total}</span>
      </p>
    </div>
  );
}

function download(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** The end of the review: what was decided, what's still open, and the review as Markdown. */
export function SummaryView() {
  const { model, answers, openGroup, openQuestion } = useReview();
  const [copied, setCopied] = useState(false);
  const counts = progress(model, answers);
  const markdown = answersToMarkdown(model, answers);
  const unvisited = model.groups.filter((g) => !groupVisit(answers, g.id));
  const { pr, round } = model.bundle;

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <div className="or:mx-auto or:max-w-5xl or:space-y-8 or:px-4 or:py-8 or:md:px-8">
      <header className="or:space-y-2">
        <p className="or:text-xs or:font-semibold or:tracking-wide or:text-accent or:uppercase">Summary</p>
        <h2 className="or:text-2xl or:font-semibold or:tracking-tight">Your review</h2>
        <p className="or:text-muted">
          Everything you decided, and what's still open. Posting to GitHub comes with the app backend; until then, copy
          the Markdown.
        </p>
      </header>

      <section className="or:grid or:gap-3 or:sm:grid-cols-3">
        <Stat label="Questions answered" value={counts.questions.answered} total={counts.questions.total} />
        <Stat label="Groups visited" value={counts.groups.visited} total={counts.groups.total} />
        <Stat
          label="Layers finished"
          value={LAYERS.filter((l) => layerStatus(answers, l)).length}
          total={LAYERS.length}
        />
      </section>

      {LAYERS.map((layer) => {
        const info = LAYER_INFO[layer];
        const status = layerStatus(answers, layer);
        const questions = model.questionsByLayer[layer];
        return (
          <section key={layer}>
            <SectionTitle>
              {info.number} · {info.title}
              {status?.state === "done" && " · done"}
            </SectionTitle>
            {status?.state === "stopped" && (
              <div className="or:mb-3 or:flex or:gap-2 or:rounded-lg or:border or:border-needs/40 or:bg-needs-soft or:p-3 or:text-[13px]">
                <OctagonX className="or:size-4 or:shrink-0 or:text-needs" aria-hidden />
                <span>
                  <span className="or:font-medium">Review stopped here.</span> {status.note}
                </span>
              </div>
            )}
            {questions.length === 0 ? (
              <p className="or:text-[13px] or:text-subtle">No questions on this layer.</p>
            ) : (
              <ul className="or:divide-y or:divide-line or:overflow-hidden or:rounded-lg or:border or:border-line or:bg-surface">
                {questions.map((question) => {
                  const answer = findAnswer(answers, question.id);
                  const option = question.options.find((o) => o.id === answer?.optionId);
                  return (
                    <li key={question.id}>
                      <button
                        type="button"
                        onClick={() => openQuestion(question.id)}
                        className="or:w-full or:px-4 or:py-2.5 or:text-left or:hover:bg-sunken"
                      >
                        <span className="or:block or:font-medium">{question.title}</span>
                        {isAnswered(answer) ? (
                          <span className="or:block or:text-[13px] or:text-muted">
                            {option && <span className="or:text-fg">→ {option.label}</span>}
                            {answer?.comment && (
                              <span className="or:block or:whitespace-pre-wrap">{answer.comment}</span>
                            )}
                          </span>
                        ) : (
                          <span className="or:block or:text-[13px] or:text-needs">unanswered</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}

      {unvisited.length > 0 && (
        <section>
          <SectionTitle>Groups you haven't visited</SectionTitle>
          <ul className="or:flex or:flex-wrap or:gap-2">
            {unvisited.map((group) => (
              <li key={group.id}>
                <button
                  type="button"
                  onClick={() => openGroup(group.id, "details")}
                  className="or:inline-flex or:items-center or:gap-2 or:rounded-md or:border or:border-line or:bg-surface or:px-3 or:py-1.5 or:text-[13px] or:hover:bg-sunken"
                >
                  <TriageDot triage={group.triage} />
                  {group.title}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <div className="or:mb-3 or:flex or:flex-wrap or:items-center or:gap-2">
          <h3 className="or:text-xs or:font-semibold or:tracking-wide or:text-muted or:uppercase">As Markdown</h3>
          <span className="or:ml-auto" />
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(markdown).then(() => setCopied(true));
            }}
            className="or:inline-flex or:items-center or:gap-1.5 or:rounded-md or:border or:border-line or:bg-surface or:px-3 or:py-1.5 or:text-[13px] or:hover:bg-sunken"
          >
            {copied ? (
              <Check className="or:size-4 or:text-harmless" aria-hidden />
            ) : (
              <Copy className="or:size-4" aria-hidden />
            )}
            {copied ? "Copied" : "Copy"}
          </button>
          <button
            type="button"
            onClick={() =>
              download(
                `onion-review-${pr.repo}-${pr.number}-round-${round.number}.json`,
                JSON.stringify(answers, null, 2)
              )
            }
            className="or:inline-flex or:items-center or:gap-1.5 or:rounded-md or:border or:border-line or:bg-surface or:px-3 or:py-1.5 or:text-[13px] or:hover:bg-sunken"
          >
            <Download className="or:size-4" aria-hidden /> answers.json
          </button>
        </div>
        <pre className="or:max-h-96 or:overflow-auto or:rounded-lg or:border or:border-line or:bg-sunken or:p-4 or:font-mono or:text-[12px] or:whitespace-pre-wrap">
          {markdown}
        </pre>
        <p className="or:mt-2 or:text-xs or:text-subtle">{plural(counts.questions.answered, "answer")} included.</p>
      </section>
    </div>
  );
}
