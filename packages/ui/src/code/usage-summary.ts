import type { Usage } from "@revonion/schema";
import { plural } from "../util";

/** How often a declaration is used, in a sentence. */
export function usageSummary(usage: Usage): string {
  if (usage.count === 0) {
    return usage.exact
      ? "Not used anywhere in the repository at the PR's head."
      : "Not used anywhere: its name isn't found anywhere else in the repository at the PR's head.";
  }
  const how = usage.exact ? `Used ${usage.count}×` : `Named on ${plural(usage.count, "line")}`;
  return `${how} in ${plural(usage.files, "file")}: a click lists the places.`;
}
