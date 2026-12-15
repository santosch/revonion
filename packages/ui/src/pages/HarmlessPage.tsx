import { waitsAsHarmless } from "../model/path";
import { groupStats } from "../model/review-model";
import { CodeSection } from "../primitives/CodeSection";
import { Page } from "../primitives/Page";
import { PageHeader, SectionTitle } from "../primitives/Typography";
import { FileList } from "../review/FileList";
import { useReview } from "../state/context";
import { plural } from "../util";

/** The groups the tooling proved harmless, at the end: their files, folded, for a look if wanted. */
export function HarmlessPage() {
  const model = useReview((s) => s.model);
  const groups = model.groups.filter((g) => waitsAsHarmless(model, g));
  const files = groups.reduce((n, g) => n + groupStats(model, g).files, 0);
  return (
    <Page>
      <PageHeader title="Proven harmless">
        <p className="rv:text-[13px] rv:text-muted">
          {plural(files, "file")} the tooling proved harmless. Nothing here needs you.
        </p>
      </PageHeader>
      {groups.map((group) => (
        <CodeSection
          key={group.id}
          label={
            <SectionTitle>
              {group.title} <span className="rv:font-normal rv:text-muted">· {group.triage.reason}</span>
            </SectionTitle>
          }
        >
          <FileList groups={[group]} />
        </CodeSection>
      ))}
    </Page>
  );
}
