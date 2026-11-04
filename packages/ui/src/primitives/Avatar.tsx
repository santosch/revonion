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
      className="or:shrink-0 or:rounded-full or:bg-sunken"
    />
  ) : (
    <span
      style={style}
      className="or:flex or:shrink-0 or:items-center or:justify-center or:rounded-full or:bg-sunken or:text-[10px] or:font-semibold or:text-muted or:uppercase"
      aria-hidden
    >
      {name.slice(0, 1)}
    </span>
  );
}
