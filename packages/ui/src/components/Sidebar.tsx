import { CircleCheck, ExternalLink, GitPullRequest, ListChecks, OctagonX } from "lucide-react";
import type { ReactNode } from "react";
import { useReview, type View } from "../context";
import { layerStatus, progress } from "../model/answers";
import { LAYER_INFO, LAYERS } from "../model/review-model";
import { cx } from "../util";
import { TriageDot } from "./Badges";
import { VisitState } from "./Groups";

function Bar({ value, total }: { value: number; total: number }) {
  const percent = total === 0 ? 100 : Math.round((value / total) * 100);
  return (
    <div
      className="or:h-1.5 or:overflow-hidden or:rounded-full or:bg-sunken"
      role="progressbar"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="or:h-full or:rounded-full or:bg-accent or:transition-[width]" style={{ width: `${percent}%` }} />
    </div>
  );
}

function NavItem({ view, label, detail, icon }: { view: View; label: string; detail?: string; icon: ReactNode }) {
  const { view: current, goTo } = useReview();
  const active = current === view;
  return (
    <button
      type="button"
      onClick={() => goTo(view)}
      aria-current={active ? "page" : undefined}
      className={cx(
        "or:flex or:w-full or:items-center or:gap-2.5 or:rounded-md or:px-2.5 or:py-1.5 or:text-left",
        active ? "or:bg-accent-soft or:font-medium or:text-accent" : "or:hover:bg-sunken"
      )}
    >
      {icon}
      <span className="or:min-w-0 or:flex-1 or:truncate">{label}</span>
      {detail && <span className="or:shrink-0 or:text-xs or:text-subtle or:tabular-nums">{detail}</span>}
    </button>
  );
}

export function Sidebar() {
  const { model, answers, view, openGroup } = useReview();
  const { pr, round } = model.bundle;
  const counts = progress(model, answers);

  return (
    <aside className="or:flex or:max-h-[38vh] or:shrink-0 or:flex-col or:overflow-y-auto or:border-b or:border-line or:bg-surface or:md:max-h-none or:md:w-72 or:md:border-r or:md:border-b-0">
      <div className="or:space-y-2 or:border-b or:border-line or:p-4">
        <a
          href={pr.url}
          target="_blank"
          rel="noreferrer"
          className="or:inline-flex or:items-center or:gap-1.5 or:text-xs or:text-muted or:hover:text-accent"
        >
          <GitPullRequest className="or:size-3.5" aria-hidden />
          {pr.owner}/{pr.repo}#{pr.number}
          <ExternalLink className="or:size-3" aria-hidden />
        </a>
        <h1 className="or:font-semibold or:leading-snug">{pr.title}</h1>
        <p className="or:text-xs or:text-muted">
          by {pr.author} · <span className="or:font-mono">{pr.headRef}</span> →{" "}
          <span className="or:font-mono">{pr.baseRef}</span>
        </p>
        <div className="or:flex or:flex-wrap or:gap-1.5 or:text-xs">
          <span className="or:rounded-full or:bg-accent-soft or:px-2 or:py-0.5 or:font-medium or:text-accent">
            Round {round.number}
          </span>
          {pr.isDraft && <span className="or:rounded-full or:bg-sunken or:px-2 or:py-0.5 or:text-muted">Draft</span>}
          <span
            className="or:rounded-full or:bg-sunken or:px-2 or:py-0.5 or:font-mono or:text-muted"
            title={pr.headSha}
          >
            {pr.headSha.slice(0, 7)}
          </span>
        </div>
      </div>

      <div className="or:space-y-2.5 or:border-b or:border-line or:p-4 or:text-xs">
        <div className="or:space-y-1">
          <div className="or:flex or:justify-between or:text-muted">
            <span>Questions</span>
            <span className="or:tabular-nums">
              {counts.questions.answered}/{counts.questions.total}
            </span>
          </div>
          <Bar value={counts.questions.answered} total={counts.questions.total} />
        </div>
        <div className="or:space-y-1">
          <div className="or:flex or:justify-between or:text-muted">
            <span>Groups visited</span>
            <span className="or:tabular-nums">
              {counts.groups.visited}/{counts.groups.total}
            </span>
          </div>
          <Bar value={counts.groups.visited} total={counts.groups.total} />
        </div>
      </div>

      <nav aria-label="Layers" className="or:space-y-0.5 or:border-b or:border-line or:p-2 or:text-[13px]">
        {LAYERS.map((layer) => {
          const info = LAYER_INFO[layer];
          const status = layerStatus(answers, layer)?.state;
          const layerCounts = counts.layers[layer];
          return (
            <NavItem
              key={layer}
              view={layer}
              label={info.title}
              detail={layerCounts.total > 0 ? `${layerCounts.answered}/${layerCounts.total}` : undefined}
              icon={
                status === "done" ? (
                  <CircleCheck className="or:size-4 or:shrink-0 or:text-harmless" aria-label="done" />
                ) : status === "stopped" ? (
                  <OctagonX className="or:size-4 or:shrink-0 or:text-needs" aria-label="stopped" />
                ) : (
                  <span className="or:flex or:size-4 or:shrink-0 or:items-center or:justify-center or:rounded-full or:border or:border-current or:text-[10px] or:font-semibold">
                    {info.number}
                  </span>
                )
              }
            />
          );
        })}
        <NavItem view="summary" label="Summary" icon={<ListChecks className="or:size-4 or:shrink-0" aria-hidden />} />
      </nav>

      {/* On small screens the list would crowd the review; groups stay reachable from the layers. */}
      <div className="or:hidden or:p-2 or:md:block">
        <p className="or:px-2.5 or:py-1.5 or:text-xs or:font-semibold or:tracking-wide or:text-muted or:uppercase">
          Groups
        </p>
        <ul className="or:space-y-0.5 or:text-[13px]">
          {model.groups.map((group) => (
            <li key={group.id}>
              <button
                type="button"
                onClick={() => openGroup(group.id, view === "architecture" ? "architecture" : "details")}
                className="or:flex or:w-full or:items-center or:gap-2.5 or:rounded-md or:px-2.5 or:py-1.5 or:text-left or:hover:bg-sunken"
              >
                <TriageDot triage={group.triage} />
                <span className="or:min-w-0 or:flex-1 or:truncate">{group.title}</span>
                <VisitState groupId={group.id} />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
