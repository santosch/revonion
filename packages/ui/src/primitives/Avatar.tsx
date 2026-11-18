import type { Person } from "@revonion/schema";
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
      className="rv:shrink-0 rv:rounded-full rv:bg-sunken"
    />
  ) : (
    <span
      style={style}
      className="rv:flex rv:shrink-0 rv:items-center rv:justify-center rv:rounded-full rv:bg-sunken rv:text-[10px] rv:font-semibold rv:text-muted rv:uppercase"
      aria-hidden
    >
      {name.slice(0, 1)}
    </span>
  );
}
