import type { LayerId } from "@onion-review/schema";
import { ArrowRight, Info, OctagonX, Package, RotateCcw, Target, TriangleAlert } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useReview } from "../context";
import { findAnswer, layerStatus, progress } from "../model/answers";
import { groupStats, LAYER_INFO, LAYERS, layerQuestions } from "../model/review-model";
import { cx, plural } from "../util";
import { TriageDot, VerdictBadge } from "./Badges";
import { EvidenceList } from "./Evidence";
import { GroupOutline, GroupSection } from "./Groups";
import { Markdown } from "./Markdown";
import { QuestionList } from "./QuestionCard";
import { Visuals } from "./Visuals";

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="or:mb-3 or:text-xs or:font-semibold or:tracking-wide or:text-muted or:uppercase">{children}</h3>
  );
}

function Card({
  title,
  icon,
  tone,
  children,
}: {
  title: string;
  icon?: ReactNode;
  tone?: "routine" | "needs";
  children: ReactNode;
}) {
  return (
    <div
      className={cx(
        "or:space-y-2 or:rounded-lg or:border or:p-4",
        tone === "routine"
          ? "or:border-routine/30 or:bg-routine-soft"
          : tone === "needs"
            ? "or:border-needs/30 or:bg-needs-soft"
            : "or:border-line or:bg-surface"
      )}
    >
      <h3 className="or:flex or:items-center or:gap-2 or:font-semibold">
        {icon}
        {title}
      </h3>
      {children}
    </div>
  );
}

function StopForm({ layer, onCancel }: { layer: LayerId; onCancel: () => void }) {
  const { setLayer, goTo } = useReview();
  const [note, setNote] = useState("");
  return (
    <div className="or:space-y-2 or:rounded-lg or:border or:border-needs/40 or:bg-needs-soft or:p-4">
      <p className="or:font-medium">Stop the review at this layer?</p>
      <p className="or:text-[13px] or:text-muted">
        Following the onion: if this layer doesn't hold up, the deeper layers aren't worth reviewing yet. Say what needs
        to change first.
      </p>
      <textarea
        aria-label="What needs to change"
        rows={3}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="What needs to change before the review continues?"
        className="or:block or:w-full or:rounded-md or:border or:border-line or:bg-surface or:px-3 or:py-2 or:text-[13px] or:focus:border-accent or:focus:outline-none"
      />
      <div className="or:flex or:gap-2">
        <button
          type="button"
          onClick={() => {
            setLayer(layer, "stopped", note.trim() || undefined);
            goTo("summary");
          }}
          className="or:rounded-md or:bg-needs or:px-3 or:py-1.5 or:text-[13px] or:font-medium or:text-on-accent or:hover:opacity-90"
        >
          Stop review here
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="or:rounded-md or:px-3 or:py-1.5 or:text-[13px] or:text-muted or:hover:text-fg"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function LayerFooter({ layer }: { layer: LayerId }) {
  const { model, answers, setLayer, goTo } = useReview();
  const [stopping, setStopping] = useState(false);
  const status = layerStatus(answers, layer);
  const counts = progress(model, answers).layers[layer];
  const next = LAYERS[LAYERS.indexOf(layer) + 1];
  const stopSuggested = model.questionsByLayer[layer].some((q) => {
    const optionId = findAnswer(answers, q.id)?.optionId;
    return q.options.some((o) => o.id === optionId && o.stopsReview);
  });

  if (status?.state === "stopped") {
    return (
      <div className="or:flex or:flex-wrap or:items-center or:gap-3 or:rounded-lg or:border or:border-needs/40 or:bg-needs-soft or:p-4">
        <OctagonX className="or:size-5 or:text-needs" aria-hidden />
        <div className="or:min-w-0 or:flex-1">
          <p className="or:font-medium">You stopped the review at this layer.</p>
          {status.note && <p className="or:text-[13px] or:text-muted">{status.note}</p>}
        </div>
        <button
          type="button"
          onClick={() => setLayer(layer, null)}
          className="or:inline-flex or:items-center or:gap-1 or:text-[13px] or:text-muted or:hover:text-fg"
        >
          <RotateCcw className="or:size-3.5" aria-hidden /> Resume
        </button>
      </div>
    );
  }

  return (
    <footer className="or:space-y-3 or:border-t or:border-line or:pt-6">
      {stopSuggested && !stopping && (
        <p className="or:flex or:items-center or:gap-2 or:text-[13px] or:text-needs">
          <TriangleAlert className="or:size-4" aria-hidden /> One of your answers says the review should stop here.
        </p>
      )}
      {stopping ? (
        <StopForm layer={layer} onCancel={() => setStopping(false)} />
      ) : (
        <div className="or:flex or:flex-wrap or:items-center or:gap-3">
          <span className="or:text-[13px] or:text-muted">
            {counts.total === 0
              ? "No questions on this layer."
              : `${counts.answered} of ${plural(counts.total, "question")} answered`}
          </span>
          <span className="or:ml-auto" />
          <button
            type="button"
            onClick={() => setStopping(true)}
            className={cx(
              "or:rounded-md or:border or:px-3 or:py-1.5 or:text-[13px]",
              stopSuggested
                ? "or:border-needs or:text-needs or:hover:bg-needs-soft"
                : "or:border-line or:text-muted or:hover:text-fg"
            )}
          >
            Stop review here…
          </button>
          <button
            type="button"
            onClick={() => {
              setLayer(layer, "done");
              goTo(next ?? "summary");
            }}
            className="or:inline-flex or:items-center or:gap-1.5 or:rounded-md or:bg-accent or:px-3 or:py-1.5 or:text-[13px] or:font-medium or:text-on-accent or:hover:opacity-90"
          >
            {status?.state === "done" ? "Done" : "Layer done"} ·{" "}
            {next ? `continue to ${LAYER_INFO[next].title}` : "see summary"}
            <ArrowRight className="or:size-4" aria-hidden />
          </button>
        </div>
      )}
    </footer>
  );
}

function LayerFrame({ layer, explanation, children }: { layer: LayerId; explanation: string; children: ReactNode }) {
  const info = LAYER_INFO[layer];
  return (
    <div className="or:mx-auto or:max-w-5xl or:space-y-8 or:px-4 or:py-8 or:md:px-8">
      <header className="or:space-y-3">
        <p className="or:text-xs or:font-semibold or:tracking-wide or:text-accent or:uppercase">
          Layer {info.number} of {LAYERS.length}
        </p>
        <h2 className="or:text-2xl or:font-semibold or:tracking-tight">{info.title}</h2>
        <p className="or:text-muted">{info.purpose}</p>
        <div className="or:flex or:gap-3 or:rounded-lg or:border or:border-accent/20 or:bg-accent-soft or:p-4">
          <Info className="or:mt-0.5 or:size-4 or:shrink-0 or:text-accent" aria-hidden />
          <Markdown>{explanation}</Markdown>
        </div>
      </header>
      {children}
      <LayerFooter layer={layer} />
    </div>
  );
}

function GroupMap() {
  const { model, openGroup } = useReview();
  return (
    <ol className="or:divide-y or:divide-line or:overflow-hidden or:rounded-lg or:border or:border-line or:bg-surface">
      {model.groups.map((group, i) => {
        const stats = groupStats(model, group);
        return (
          <li key={group.id}>
            <button
              type="button"
              onClick={() => openGroup(group.id, "architecture")}
              className="or:flex or:w-full or:items-center or:gap-3 or:px-4 or:py-2.5 or:text-left or:hover:bg-sunken"
            >
              <span className="or:w-5 or:shrink-0 or:text-right or:font-mono or:text-xs or:text-subtle">{i + 1}</span>
              <TriageDot triage={group.triage} />
              <span className="or:min-w-0 or:flex-1">
                <span className="or:block or:truncate or:font-medium">{group.title}</span>
                <span className="or:block or:truncate or:text-xs or:text-muted">{group.triage.reason}</span>
              </span>
              <span className="or:hidden or:shrink-0 or:font-mono or:text-xs or:text-subtle or:sm:block">
                <span className="or:text-add">+{stats.additions}</span>{" "}
                <span className="or:text-del">−{stats.deletions}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function BigPictureLayer() {
  const { model } = useReview();
  const { bigPicture } = model.bundle.layers;
  const { linkedIssues } = model.bundle.pr;
  return (
    <LayerFrame layer="big-picture" explanation={bigPicture.explanation}>
      <section className="or:grid or:gap-4 or:md:grid-cols-2">
        <Card title="What the PR says it does" icon={<Target className="or:size-4 or:text-accent" aria-hidden />}>
          <Markdown>{bigPicture.statedIntent}</Markdown>
          {linkedIssues.length > 0 && (
            <ul className="or:space-y-1 or:pt-1 or:text-[13px]">
              {linkedIssues.map((issue) => (
                <li key={issue.number}>
                  <a href={issue.url} target="_blank" rel="noreferrer" className="or:text-accent or:hover:underline">
                    #{issue.number} {issue.title}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="What the code actually does" icon={<Package className="or:size-4 or:text-accent" aria-hidden />}>
          <Markdown>{bigPicture.delivered}</Markdown>
        </Card>
      </section>
      {bigPicture.scopeNotes.length > 0 && (
        <Card
          title="Scope notes"
          tone="routine"
          icon={<TriangleAlert className="or:size-4 or:text-routine" aria-hidden />}
        >
          <ul className="or:list-disc or:space-y-1 or:pl-5">
            {bigPicture.scopeNotes.map((note) => (
              <li key={note}>
                <Markdown>{note}</Markdown>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {bigPicture.visuals.length > 0 && (
        <section>
          <SectionTitle>Screenshots and diagrams</SectionTitle>
          <Visuals visuals={bigPicture.visuals} />
        </section>
      )}
      <section>
        <SectionTitle>The change in {plural(model.groups.length, "group")}</SectionTitle>
        <GroupMap />
      </section>
      <QuestionList questions={model.questionsByLayer["big-picture"]} title="Your decisions on the big picture" />
    </LayerFrame>
  );
}

export function ArchitectureLayer() {
  const { model } = useReview();
  const { architecture } = model.bundle.layers;
  return (
    <LayerFrame layer="architecture" explanation={architecture.explanation}>
      {architecture.dependencyChanges.length > 0 && (
        <section>
          <SectionTitle>Dependencies</SectionTitle>
          <div className="or:overflow-x-auto or:rounded-lg or:border or:border-line or:bg-surface">
            <table className="or:w-full or:text-[13px]">
              <tbody className="or:divide-y or:divide-line">
                {architecture.dependencyChanges.map((dep) => (
                  <tr key={`${dep.ecosystem}:${dep.name}`}>
                    <td className="or:px-4 or:py-2 or:font-mono or:font-medium">{dep.name}</td>
                    <td className="or:px-4 or:py-2 or:text-muted">{dep.ecosystem}</td>
                    <td className="or:px-4 or:py-2">
                      {dep.change}
                      {dep.from && ` from ${dep.from}`}
                      {dep.to && ` ${dep.from ? "to" : "at"} ${dep.to}`}
                    </td>
                    <td className="or:px-4 or:py-2 or:text-muted">{dep.license ?? "license unknown"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <section className="or:space-y-3">
        <SectionTitle>Groups</SectionTitle>
        {model.groups.map((group) => (
          <GroupOutline key={group.id} group={group} />
        ))}
      </section>
      <QuestionList questions={layerQuestions(model, "architecture")} title="Other decisions on the architecture" />
    </LayerFrame>
  );
}

export function DetailsLayer() {
  const { model, openGroup } = useReview();
  const { details } = model.bundle.layers;
  const { evidence, feedbackChecks, omitted } = model.bundle;
  const checkGroup = (checkId: string) =>
    model.bundle.questions.find((q) => q.kind === "feedback" && q.feedbackCheckId === checkId)?.groupId;

  return (
    <LayerFrame layer="details" explanation={details.explanation}>
      <section className="or:grid or:gap-4 or:md:grid-cols-2">
        {details.blindSpots.length > 0 && (
          <Card
            title="What the checks won't catch"
            tone="needs"
            icon={<TriangleAlert className="or:size-4 or:text-needs" aria-hidden />}
          >
            <ul className="or:list-disc or:space-y-1 or:pl-5 or:text-[13.5px]">
              {details.blindSpots.map((spot) => (
                <li key={spot}>{spot}</li>
              ))}
            </ul>
          </Card>
        )}
        {evidence.length > 0 && (
          <Card title="Evidence">
            <EvidenceList evidence={evidence} />
          </Card>
        )}
      </section>

      {feedbackChecks.length > 0 && (
        <section>
          <SectionTitle>Earlier feedback</SectionTitle>
          <ul className="or:divide-y or:divide-line or:overflow-hidden or:rounded-lg or:border or:border-line or:bg-surface">
            {feedbackChecks.map((check) => {
              const groupId = checkGroup(check.id);
              return (
                <li key={check.id}>
                  <button
                    type="button"
                    disabled={!groupId}
                    onClick={() => groupId && openGroup(groupId, "details")}
                    className="or:flex or:w-full or:items-center or:gap-3 or:px-4 or:py-2.5 or:text-left or:enabled:hover:bg-sunken"
                  >
                    <VerdictBadge verdict={check.verdict} />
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
        <SectionTitle>Groups in reading order</SectionTitle>
        {model.groups.map((group) => (
          <GroupSection key={group.id} group={group} />
        ))}
      </section>

      <QuestionList questions={layerQuestions(model, "details")} title="Other decisions on the details" />

      {omitted.length > 0 && (
        <section>
          <SectionTitle>Not analysed</SectionTitle>
          <ul className="or:space-y-1 or:text-[13px] or:text-muted">
            {omitted.map((file) => (
              <li key={file.path} className="or:flex or:gap-2">
                <span className="or:font-mono">{file.path}</span>
                <span>· {file.reason.replaceAll("-", " ")}</span>
                {file.detail && <span>· {file.detail}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </LayerFrame>
  );
}
