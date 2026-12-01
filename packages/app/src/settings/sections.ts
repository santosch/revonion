export type SettingsSection = "profile" | "generation" | "appearance" | "diff" | "keyboard" | "updates";

/** What a review's settings show: the account, the diff, the keyboard. */
export const IN_A_REVIEW: SettingsSection[] = ["profile", "diff", "keyboard"];
