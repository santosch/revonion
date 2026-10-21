import type { Group } from "@onion-review/schema";
import { FileDiff } from "../code/FileDiff";
import { groupFiles, groupStats } from "../model/review-model";
import { FULL_BLEED } from "../primitives/layout";
import { SectionTitle } from "../primitives/Typography";
import { useReview } from "../state/context";
import { cx, plural } from "../util";

/**
 * All of a group's code, file after file across the full width, one hairline between files.
 * Changes in the same files that belong to other groups stay collapsed, with their group named.
 */
export function GroupCode({ group }: { group: Group }) {
  const { model, diffMode } = useReview();
  const files = groupFiles(model, group);
  const stats = groupStats(model, group);
  return (
    <section className="or:space-y-4">
      <SectionTitle>
        The code{" "}
        <span className="or:font-normal or:text-muted">
          ({plural(files.length, "file")}, +{stats.additions} −{stats.deletions})
        </span>
      </SectionTitle>
      <div className={cx(FULL_BLEED, "or:divide-y or:divide-line or:border-y or:border-line")}>
        {files.map(({ file, hunks }) => (
          <FileDiff
            key={file.path}
            file={file}
            hunks={hunks}
            mode={diffMode}
            describeOther={(hunk) => {
              const owner = model.groupByHunk.get(hunk.id);
              return owner ? `Changed lines from “${owner.title}”` : "Changed lines from another group";
            }}
          />
        ))}
      </div>
    </section>
  );
}
