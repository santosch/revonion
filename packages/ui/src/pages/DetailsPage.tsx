import { warningState } from "../model/answers";
import { Page } from "../primitives/Page";
import { PageHeader } from "../primitives/Typography";
import { FileList } from "../review/FileList";
import { useReview } from "../state/context";
import { plural } from "../util";

/** A group's code, every file open, with the warnings at their lines. */
export function DetailsPage({ groupId }: { groupId: string }) {
  const { model, answers } = useReview();
  const group = model.groupById.get(groupId);
  if (!group) return null;
  const warnings = model.warningsByGroup.get(group.id) ?? [];
  const open = warnings.filter((w) => warningState(answers, w) === "open").length;
  return (
    <Page>
      <PageHeader title="Details">
        <p className="or:text-[13px] or:text-muted">
          The code of “{group.title}”
          {warnings.length > 0 && (
            <>
              {" · "}
              <span className={open > 0 ? "or:text-routine-text" : undefined}>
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
