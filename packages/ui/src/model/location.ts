/**
 * Where the host keeps the page of the review that's shown, e.g. the browser's address and history,
 * so back and forward (the browser's buttons, Alt+← and Alt+→, a mouse's side buttons) move between
 * the review's pages. A page is named by its key (`stepKey`: "big-picture", "group:<id>",
 * "decision:<id>"…).
 */
export interface StepLocation {
  /** The page the location names now, if any. */
  current(): string | null;
  /** The reviewer moved to another page: a new entry in the history. */
  navigate(key: string): void;
  /** The page shown without a move of the reviewer's (the review opening there): no new entry. */
  name(key: string): void;
  /** Hears the location change to another page (back, forward); returns how to stop listening. */
  listen(onChange: (key: string | null) => void): () => void;
}
