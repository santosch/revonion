import { ArrowLeft } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { wholeFileLines } from "../model/file-view";
import { languageFor } from "../model/language";
import type { CodeLine } from "../model/diff";
import { Button } from "../primitives/Button";
import { Dialog } from "../primitives/Dialog";
import { GitHubMark } from "../primitives/GitHubMark";
import { IconAction } from "../primitives/IconAction";
import { useMaybeReview } from "../state/context";
import { definitionFile, type Definition } from "./code-facts";
import { CodeNavContext } from "./code-nav";
import { DiffView } from "./DiffView";
import { asItems } from "./items";

/**
 * Going to declarations within a review: Ctrl/Cmd-click on a name opens the file it is declared in,
 * at its line, in a window over the page, so the review stays where it was. A click there goes on
 * to the next declaration; Back returns along the way, closing returns to the review.
 */
export function CodeNavigation({ children }: { children: ReactNode }) {
  const [trail, setTrail] = useState<Definition[]>([]);
  const nav = useMemo(() => ({ openDefinition: (d: Definition) => setTrail((t) => [...t, d]) }), []);
  const shown = trail.at(-1);
  return (
    <CodeNavContext value={nav}>
      {children}
      <Dialog
        open={Boolean(shown)}
        onClose={() => setTrail([])}
        size="full"
        title={shown && <span className="rv:font-mono rv:text-[13px]">{`${shown.path}:${shown.line}`}</span>}
        actions={
          shown && (
            <>
              {trail.length > 1 && (
                <Button
                  variant="quiet"
                  size="sm"
                  icon={<ArrowLeft className="rv:size-4" aria-hidden />}
                  onClick={() => setTrail((t) => t.slice(0, -1))}
                >
                  Back
                </Button>
              )}
              <GitHubLink definition={shown} />
            </>
          )
        }
      >
        {/* Keyed, so each step starts at its line. */}
        {shown && <DefinitionView key={`${trail.length}:${shown.path}:${shown.line}`} definition={shown} />}
      </Dialog>
    </CodeNavContext>
  );
}

function DefinitionView({ definition }: { definition: Definition }) {
  const bundle = useMaybeReview((s) => s.model.bundle);
  const diffMode = useMaybeReview((s) => s.diffMode);
  const found = bundle ? definitionFile(bundle, definition.path) : null;
  const lang = languageFor(definition.path);
  if (!found) {
    return (
      <p className="rv:p-8 rv:text-[13px] rv:text-muted">
        This file isn't in the review: <GitHubLink definition={definition} named />
      </p>
    );
  }
  if (found.kind === "pr") {
    return (
      <DiffView
        items={asItems(wholeFileLines(found.file))}
        lang={languageFor(found.file.path, found.file.language)}
        mode={diffMode ?? "split"}
        file={found.file}
        commentPath={found.file.path}
        reveal={definition.line}
      />
    );
  }
  const lines: CodeLine[] = found.content
    .replace(/\n$/, "")
    .split("\n")
    .map((text, i) => ({ kind: "ctx", oldNo: i + 1, newNo: i + 1, text }));
  return <DiffView items={asItems(lines)} lang={lang} mode="plain" reveal={definition.line} />;
}

/** The declaration's file on GitHub: the GitHub mark, or with `named` its path as the link. */
function GitHubLink({ definition, named = false }: { definition: Definition; named?: boolean }) {
  const pr = useMaybeReview((s) => s.model.bundle.pr);
  if (!pr) return null;
  const repository = pr.url.replace(/\/pull\/\d+.*$/, "");
  const href = `${repository}/blob/${pr.headSha}/${definition.path.split("/").map(encodeURIComponent).join("/")}#L${definition.line}`;
  return named ? (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      data-rv-tip="On GitHub"
      className="rv:font-mono rv:text-fg rv:transition-colors rv:hover:text-accent"
    >
      {definition.path}
    </a>
  ) : (
    <IconAction href={href} label="The file on GitHub">
      <GitHubMark className="rv:size-4" />
    </IconAction>
  );
}
