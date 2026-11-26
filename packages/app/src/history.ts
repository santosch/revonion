import type { StepLocation } from "@revonion/ui";

// The app's place in the browser's address and history: which review (?review=, ?demo, ?bundle=)
// and which of its pages (&page=). Opening a review and moving between its pages are entries in the
// history, so the browser's back and forward (Alt+← and Alt+→, a mouse's side buttons) go back to
// the page before, and from a review's first page back to the list of PRs.

const PAGE = "page";

/** The address's parameters, as written, the page aside. */
const others = () =>
  window.location.search
    .slice(1)
    .split("&")
    .filter((part) => part !== "" && !part.startsWith(`${PAGE}=`));

/** The query with the page set to `key` (its colon kept readable), the rest as it is. */
const withPage = (key: string) =>
  `?${[...others(), `${PAGE}=${encodeURIComponent(key).replaceAll("%3A", ":")}`].join("&")}`;

/** An address with this query: `?…`, or "" for none. */
const at = (query: string) => `${window.location.pathname}${query}`;

/** Opens another place: a new entry in the history. */
export function pushQuery(query: string): void {
  window.history.pushState(null, "", at(query));
}

/** Names the place shown without a move of the reviewer's: no new entry. */
export function replaceQuery(query: string): void {
  window.history.replaceState(null, "", at(query));
}

/** The review's page in the address, next to which review it is. */
export const browserLocation: StepLocation = {
  current: () => new URLSearchParams(window.location.search).get(PAGE),
  navigate: (key) => pushQuery(withPage(key)),
  name: (key) => replaceQuery(withPage(key)),
  listen: (onChange) => {
    const changed = () => onChange(browserLocation.current());
    window.addEventListener("popstate", changed);
    return () => window.removeEventListener("popstate", changed);
  },
};
