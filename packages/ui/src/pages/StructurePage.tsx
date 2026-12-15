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
  const model = useReview((s) => s.model);
  const goToGroup = useReview((s) => s.goToGroup);
  const { architecture } = model.bundle.layers;
  const groups = walkedGroups(model);
  // The groups in runs under their section's heading; one run without a heading below six groups.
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
          <Markdown className="rv:text-[15px] rv:leading-relaxed">{architecture.explanation}</Markdown>
        )}
      </PageHeader>
      {architecture.dependencyChanges.length > 0 && (
        <section className="rv:space-y-3">
          <SectionTitle>Dependencies</SectionTitle>
          <table className="rv:w-full rv:text-[13px]">
            <tbody>
              {architecture.dependencyChanges.map((dep) => (
                <tr key={`${dep.ecosystem}:${dep.name}`} className="rv:border-y rv:border-line">
                  <td className="rv:py-2 rv:pr-4 rv:font-mono rv:font-medium">{dep.name}</td>
                  <td className="rv:py-2 rv:pr-4">
                    {dep.change}
                    {dep.from && ` from ${dep.from}`}
                    {dep.to && ` ${dep.from ? "to" : "at"} ${dep.to}`}
                  </td>
                  <td className="rv:py-2 rv:pr-4 rv:text-muted">{dep.ecosystem}</td>
                  <td className="rv:py-2 rv:text-muted">{dep.license ?? "license unknown"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <section className="rv:space-y-3">
        <SectionTitle>{plural(groups.length, "group")}, in reading order</SectionTitle>
        {runs.map((run) => (
          <div key={run.groups[0]!.id} className="rv:space-y-1.5">
            {run.section && (
              <p className="rv:pt-3 rv:text-[11px] rv:font-semibold rv:tracking-wider rv:text-subtle rv:uppercase">
                {run.section}
              </p>
            )}
            <RowList ordered>
              {run.groups.map((group) => {
                const stats = groupStats(model, group);
                return (
                  <RowButton key={group.id} onClick={() => goToGroup(group.id)} className="rv:gap-3 rv:py-2.5">
                    <TriageDot triage={group.triage} />
                    <span className="rv:min-w-0 rv:flex-1 rv:truncate">{group.title}</span>
                    <span className="rv:hidden rv:shrink-0 rv:text-xs rv:text-subtle rv:sm:block">
                      {plural(stats.files, "file")}
                    </span>
                    <span className="rv:hidden rv:w-20 rv:shrink-0 rv:text-right rv:font-mono rv:text-xs rv:sm:block">
                      <span className="rv:text-add">+{stats.additions}</span>{" "}
                      <span className="rv:text-del">−{stats.deletions}</span>
                    </span>
                    <ArrowRight className="rv:size-4 rv:shrink-0 rv:text-subtle" aria-hidden />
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
