import { GitHubTag, GitHubThreadView } from "../code/GitHubThread";
import { useCodeComments } from "../code/comments";
import { threadsOffCode } from "../model/github-sync";
import { ownDecisions } from "../model/path";
import { Page } from "../primitives/Page";
import { SectionTitle } from "../primitives/Typography";
import { FileList } from "../review/FileList";
import { GroupHeader } from "../review/GroupHeader";
import { useReview } from "../state/context";

/**
 * A group's page: what it changes, and its files with the structure they add, folded. A group
 * without a details page (routine) has its code here, one click away. Conversations on GitHub
 * about its files that no code on show carries are here too, above the files.
 */
export function GroupPage({ groupId }: { groupId: string }) {
  const { model, github } = useReview();
  const comments = useCodeComments();
  const group = model.groupById.get(groupId);
  if (!group) return null;
  const decisions = ownDecisions(model, group).length;
  const offCode = threadsOffCode(model, comments?.threads ?? [], group.id);
  return (
    <Page>
      <GroupHeader group={group} showReason={decisions === 0} />
      {offCode.length > 0 && (
        <section className="rv:space-y-4">
          <SectionTitle>On GitHub, outside the code below</SectionTitle>
          {offCode.map((thread) => (
            <div key={thread.id} className="rv:space-y-2">
              <p className="rv:flex rv:items-center rv:gap-2 rv:font-mono rv:text-xs rv:text-muted">
                {thread.path}
                {thread.at === "file" && <GitHubTag>On the file</GitHubTag>}
              </p>
              <GitHubThreadView thread={thread} github={github} />
            </div>
          ))}
        </section>
      )}
      <FileList groups={[group]} />
    </Page>
  );
}
