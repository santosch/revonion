import { waitsAsHarmless } from "../model/path";
import { groupStats } from "../model/review-model";
import { Page } from "../primitives/Page";
import { PageHeader, SectionTitle } from "../primitives/Typography";
import { FileList } from "../review/FileList";
import { useReview } from "../state/context";
import { plural } from "../util";

/** The groups the tooling proved harmless, at the end: their files, folded, for a look if wanted. */
export function HarmlessPage() {
  const { model } = useReview();
  const groups = model.groups.filter((g) => waitsAsHarmless(model, g));
  const files = groups.reduce((n, g) => n + groupStats(model, g).files, 0);
  return (
    <Page>
      <PageHeader title="Proven harmless">
        <p className="or:text-[13px] or:text-muted">
          {plural(files, "file")} the tooling proved harmless. Nothing here needs you.
        </p>
      </PageHeader>
      {groups.map((group) => (
        <section key={group.id} className="or:space-y-3">
          <SectionTitle>
            {group.title} <span className="or:font-normal or:text-muted">· {group.triage.reason}</span>
          </SectionTitle>
          <FileList groups={[group]} />
        </section>
      ))}
    </Page>
  );
}
