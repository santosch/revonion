import { useReview } from "../state/context";
import { Account, DiffSettings, KeyboardSettings } from "./panes";
import { REVIEW_PANES, type ReviewPane } from "./review-panes";
import { SettingsWindow, type SettingsPane } from "./SettingsWindow";

/**
 * The review's own settings, where the host has none to open: the GitHub account the review acts
 * as (when it reaches GitHub), the diff, the keyboard. The same window as the app's settings.
 */
export function ReviewSettings() {
  const settingsShown = useReview((s) => s.settingsShown);
  const openSettings = useReview((s) => s.openSettings);
  const diffMode = useReview((s) => s.diffMode);
  const setDiffMode = useReview((s) => s.setDiffMode);
  const diffOptions = useReview((s) => s.diffOptions);
  const setDiffOptions = useReview((s) => s.setDiffOptions);
  const github = useReview((s) => s.github);
  const viewer = github.review?.viewer;
  const panes: SettingsPane<ReviewPane>[] = [
    ...(github.available
      ? [
          {
            id: "profile" as const,
            ...REVIEW_PANES.profile,
            content: (
              <Account
                who={viewer ?? null}
                note={viewer ? undefined : (github.error ?? "Asking GitHub who you are…")}
              />
            ),
          },
        ]
      : []),
    {
      id: "diff",
      ...REVIEW_PANES.diff,
      content: <DiffSettings mode={diffMode} onMode={setDiffMode} options={diffOptions} onOptions={setDiffOptions} />,
    },
    { id: "keyboard", ...REVIEW_PANES.keyboard, content: <KeyboardSettings /> },
  ];
  return <SettingsWindow shown={settingsShown} onShow={openSettings} panes={panes} />;
}
