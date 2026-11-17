import type { Group } from "@revonion/schema";
import { ArrowRight } from "lucide-react";
import { sectionOf, walkedGroups } from "../model/path";
import { groupStats } from "../model/review-model";
import { Markdown } from "../primitives/Markdown";
import { Page } from "../primitives/Page";
import { RowButton, RowList } from "../primitives/RowList";
import { PageHeader, SectionTitle } from "../primitives/Typography";
import { TriageDot } from "../review/tags";
import { useReview } from "../state/context";
import { plural } from "../util";

/** How the change is built: what spans its groups, its dependencies, and the groups in order. */
export function StructurePage() {
  const { model, goToGroup } = useReview();
  const { architecture } = model.bundle.layers;
  const groups = walkedGroups(model);
  // The groups in runs under their section's heading; one run without a heading below ten groups.
  const runs: { section: string | undefined; groups: Group[] }[] = [];
  for (const group of groups) {
    const section = sectionOf(model, group);
    const last = runs.at(-1);
    if (last && last.section === section) last.groups.push(group);
    else runs.push({ section, groups: [group] });
  }
  return (
    <Page>
      <PageHeader title="Structure">
        {architecture.explanation.trim() && (
          <Markdown className="or:text-[15px] or:leading-relaxed">{architecture.explanation}</Markdown>
        )}
      </PageHeader>
      {architecture.dependencyChanges.length > 0 && (
        <section className="or:space-y-3">
          <SectionTitle>Dependencies</SectionTitle>
          <table className="or:w-full or:text-[13px]">
            <tbody>
              {architecture.dependencyChanges.map((dep) => (
                <tr key={`${dep.ecosystem}:${dep.name}`} className="or:border-y or:border-line">
                  <td className="or:py-2 or:pr-4 or:font-mono or:font-medium">{dep.name}</td>
                  <td className="or:py-2 or:pr-4">
                    {dep.change}
                    {dep.from && ` from ${dep.from}`}
                    {dep.to && ` ${dep.from ? "to" : "at"} ${dep.to}`}
                  </td>
                  <td className="or:py-2 or:pr-4 or:text-muted">{dep.ecosystem}</td>
                  <td className="or:py-2 or:text-muted">{dep.license ?? "license unknown"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <section className="or:space-y-3">
        <SectionTitle>{plural(groups.length, "group")}, in reading order</SectionTitle>
        {runs.map((run) => (
          <div key={run.groups[0]!.id} className="or:space-y-1.5">
            {run.section && (
              <p className="or:pt-3 or:text-[11px] or:font-semibold or:tracking-wider or:text-subtle or:uppercase">
                {run.section}
              </p>
            )}
            <RowList ordered>
              {run.groups.map((group) => {
                const stats = groupStats(model, group);
                return (
                  <RowButton key={group.id} onClick={() => goToGroup(group.id)} className="or:gap-3 or:py-2.5">
                    <TriageDot triage={group.triage} />
                    <span className="or:min-w-0 or:flex-1 or:truncate">{group.title}</span>
                    <span className="or:hidden or:shrink-0 or:text-xs or:text-subtle or:sm:block">
                      {plural(stats.files, "file")}
                    </span>
                    <span className="or:hidden or:w-20 or:shrink-0 or:text-right or:font-mono or:text-xs or:sm:block">
                      <span className="or:text-add">+{stats.additions}</span>{" "}
                      <span className="or:text-del">−{stats.deletions}</span>
                    </span>
                    <ArrowRight className="or:size-4 or:shrink-0 or:text-subtle" aria-hidden />
                  </RowButton>
                );
              })}
            </RowList>
          </div>
        ))}
      </section>
    </Page>
  );
}
