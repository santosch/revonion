import { MessageSquare } from "lucide-react";
import { FileName } from "../code/CodeBlock";
import { GitHubTag, GitHubThreadView } from "../code/GitHubThread";
import { useCodeComments } from "../code/comments";
import { threadsOffCode } from "../model/github-sync";
import { ownDecisions } from "../model/path";
import { Fold } from "../primitives/Fold";
import { Page } from "../primitives/Page";
import { FileList } from "../review/FileList";
import { GroupHeader } from "../review/GroupHeader";
import { useReview } from "../state/context";
import { plural } from "../util";

/**
 * A group's page: what it changes, and its files with the structure they add, folded. A group
 * without a details page (routine) has its code here, one click away. Conversations on GitHub
 * about its files that no code on show carries fold into a card under the files; opened, each
 * conversation has its file as its header.
 */
export function GroupPage({ groupId }: { groupId: string }) {
  const { model, github } = useReview();
  const comments = useCodeComments();
  const group = model.groupById.get(groupId);
  if (!group) return null;
  const decisions = ownDecisions(model, group).length;
  const offCode = threadsOffCode(model, comments?.threads ?? [], group.id);
  const outdated = offCode.filter((t) => t.outdated).length;
  const resolved = offCode.filter((t) => t.resolved).length;
  const notes = [outdated > 0 && `${outdated} outdated`, resolved > 0 && `${resolved} resolved`].filter(Boolean);
  return (
    <Page>
      <GroupHeader group={group} showReason={decisions === 0} />
      <FileList groups={[group]} />
      {offCode.length > 0 && (
        <Fold
          icon={<MessageSquare className="rv:size-4 rv:shrink-0" aria-hidden />}
          summary={`${plural(offCode.length, "conversation")} on GitHub about these files, not at the code shown${notes.length > 0 ? ` (${notes.join(", ")})` : ""}`}
        >
          <ul className="rv:divide-y rv:divide-line">
            {offCode.map((thread) => (
              <li key={thread.id}>
                <header className="rv:flex rv:min-w-0 rv:items-center rv:gap-2.5 rv:border-b rv:border-line rv:bg-sunken/60 rv:px-4 rv:py-2.5 rv:text-[13px]">
                  <FileName path={thread.path} />
                  {thread.at === "file" && <GitHubTag>On the file</GitHubTag>}
                </header>
                <div className="rv:px-4 rv:py-4">
                  <GitHubThreadView thread={thread} github={github} />
                </div>
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </Page>
  );
}
