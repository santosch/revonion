import { ownDecisions } from "../model/path";
import { Page } from "../primitives/Page";
import { FileList } from "../review/FileList";
import { GroupHeader } from "../review/GroupHeader";
import { useReview } from "../state/context";

/**
 * A group's page: what it changes, and its files with the structure they add, folded. A group
 * without a details page (routine) has its code here, one click away.
 */
export function GroupPage({ groupId }: { groupId: string }) {
  const { model } = useReview();
  const group = model.groupById.get(groupId);
  if (!group) return null;
  const decisions = ownDecisions(model, group).length;
  return (
    <Page>
      <GroupHeader group={group} showReason={decisions === 0} />
      <FileList groups={[group]} />
    </Page>
  );
}
