import { useOpenWarnings } from "../code/warnings";
import { Page } from "../primitives/Page";
import { PageHeader } from "../primitives/Typography";
import { FileList } from "../review/FileList";
import { useReview } from "../state/context";
import { plural } from "../util";

/** A group's code, every file open, with the warnings at their lines. */
export function DetailsPage({ groupId }: { groupId: string }) {
  const model = useReview((s) => s.model);
  const warnings = model.warningsByGroup.get(groupId) ?? [];
  const open = useOpenWarnings(warnings);
  const group = model.groupById.get(groupId);
  if (!group) return null;
  return (
    <Page>
      <PageHeader title="Code">
        <p className="rv:text-[13px] rv:text-muted">
          “{group.title}”
          {warnings.length > 0 && (
            <>
              {" · "}
              <span className={open > 0 ? "rv:text-routine-text" : undefined}>
                {plural(warnings.length, "warning")}
                {open < warnings.length && `, ${open} open`}
              </span>
            </>
          )}
        </p>
      </PageHeader>
      <FileList groups={[group]} open />
    </Page>
  );
}
