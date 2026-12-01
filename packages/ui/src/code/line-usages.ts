import type { Usage } from "@revonion/schema";
import { use, useMemo } from "react";
import { ReviewContext } from "../state/context";

/** The usages of a file's declarations by their new line, and where a place is on GitHub. */
export interface LineUsages {
  byLine: Map<number, Usage>;
  link: (place: { path: string; line: number }) => string;
}

export function useLineUsages(path: string | undefined): LineUsages | null {
  const review = use(ReviewContext);
  const bundle = review?.model.bundle;
  const shown = review?.diffOptions.usageCounts ?? true;
  return useMemo(() => {
    const usages = bundle?.usages.filter((u) => u.path === path) ?? [];
    if (!bundle || !shown || usages.length === 0) return null;
    // The repository's page, from the PR's.
    const repository = bundle.pr.url.replace(/\/pull\/\d+.*$/, "");
    return {
      byLine: new Map(usages.map((u) => [u.line, u])),
      link: (place) =>
        `${repository}/blob/${bundle.pr.headSha}/${place.path.split("/").map(encodeURIComponent).join("/")}#L${place.line}`,
    };
  }, [bundle, path, shown]);
}
