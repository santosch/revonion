import type { LineComment } from "@revonion/schema";

/** A comment as the code views write it; the review fills in id and time for new ones. */
export type LineCommentInput = Omit<LineComment, "id" | "createdAt"> & { id?: string };
