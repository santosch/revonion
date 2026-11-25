import { MessageSquare } from "lucide-react";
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
 * about its files that no code on show carries fold into one row under the files, each a card
 * when opened.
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
          <ul className="rv:space-y-2">
            {offCode.map((thread) => (
              <li
                key={thread.id}
                className="rv:space-y-3 rv:rounded-lg rv:border rv:border-line rv:bg-surface rv:px-4 rv:py-3"
              >
                <p className="rv:flex rv:min-w-0 rv:items-center rv:gap-2 rv:font-mono rv:text-xs rv:text-muted">
                  <span className="rv:truncate">{thread.path}</span>
                  {thread.at === "file" && <GitHubTag>On the file</GitHubTag>}
                </p>
                <GitHubThreadView thread={thread} github={github} />
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </Page>
  );
}
