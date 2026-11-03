import type { Person, Reviewer, ReviewerState } from "@revonion/schema";
import { Check, MessageSquare, Minus, X } from "lucide-react";
import { useState } from "react";

/** Someone's GitHub picture; their initial while it loads or when there is none. */
export function Avatar({ who, size }: { who: Person | { team: string }; size: number }) {
  const [failed, setFailed] = useState(false);
  const name = "login" in who ? who.login : who.team;
  const url = "login" in who && !failed ? who.avatarUrl : "";
  const style = { width: size, height: size };
  return url ? (
    <img
      src={`${url}${url.includes("?") ? "&" : "?"}s=${size * 2}`}
      alt=""
      style={style}
      onError={() => setFailed(true)}
      className="shrink-0 rounded-full bg-(--orv-sunken)"
    />
  ) : (
    <span
      style={style}
      className="flex shrink-0 items-center justify-center rounded-full bg-(--orv-sunken) text-[10px] font-semibold text-(--orv-muted) uppercase"
      aria-hidden
    >
      {name.slice(0, 1)}
    </span>
  );
}

/** Each review state's badge; those still asked to review show faded, without one. */
const STATE: Record<ReviewerState, { label: string; icon: typeof Check | null; badge: string }> = {
  "approved": { label: "approved", icon: Check, badge: "bg-(--orv-approve) text-white" },
  "changes-requested": { label: "asked for changes", icon: X, badge: "bg-(--orv-needs) text-white" },
  "commented": { label: "commented", icon: MessageSquare, badge: "bg-(--orv-muted) text-(--orv-canvas)" },
  "dismissed": { label: "review dismissed", icon: Minus, badge: "bg-(--orv-subtle) text-(--orv-canvas)" },
  "requested": { label: "not reviewed yet", icon: null, badge: "" },
};

/** How many reviewers show before "+n". */
const SHOWN = 5;

/** A PR's reviewers as small avatars, each with a badge for where they stand. */
export function Reviewers({ reviewers }: { reviewers: Reviewer[] }) {
  if (reviewers.length === 0) return null;
  const name = (r: Reviewer) => ("login" in r.who ? r.who.login : r.who.team);
  const label = reviewers.map((r) => `${name(r)} ${STATE[r.state].label}`).join(", ");
  return (
    <span className="flex items-center gap-1.5" title={label} aria-label={`Reviewers: ${label}`}>
      {reviewers.slice(0, SHOWN).map((reviewer) => {
        const { icon: Icon, badge } = STATE[reviewer.state];
        return (
          <span key={name(reviewer)} className={Icon ? "relative" : "relative opacity-55"}>
            <Avatar who={reviewer.who} size={20} />
            {Icon && (
              <span
                className={`absolute -right-1 -bottom-1 flex size-3 items-center justify-center rounded-full ring-2 ring-(--orv-canvas) ${badge}`}
              >
                <Icon className="size-2" strokeWidth={3.5} aria-hidden />
              </span>
            )}
          </span>
        );
      })}
      {reviewers.length > SHOWN && <span className="text-[12px] text-(--orv-muted)">+{reviewers.length - SHOWN}</span>}
    </span>
  );
}
