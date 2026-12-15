import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { tokenize, type Tokens } from "../highlight/highlighter";
import { LANGUAGES, type Language } from "../model/language";
import { Markdown } from "../primitives/Markdown";

// What a name in the code is, as an editor shows it on hover: its signature, highlighted like the
// code, then its documentation, then what can be done with it.

/** A language server's hover (Markdown): its leading code block apart, the rest as text. */
function splitHover(markdown: string): { code: string; lang: string; rest: string } | null {
  const match = /^\s*```([\w-]*)\n([\s\S]*?)\n?```\s*/.exec(markdown);
  return match ? { lang: match[1] ?? "", code: match[2] ?? "", rest: markdown.slice(match[0].length).trim() } : null;
}

export function CodeHover({ markdown, children }: { markdown: string | null; children?: ReactNode }) {
  const split = markdown === null ? null : splitHover(markdown);
  return (
    <div className="rv:divide-y rv:divide-line rv:text-[13px]">
      {split ? (
        <>
          {/* Keyed by its code: moving to the next name starts it anew, not with the last one's colours. */}
          <Signature key={`${split.lang}\n${split.code}`} code={split.code} lang={split.lang} />
          {split.rest && <Markdown className="rv:px-3 rv:py-2 rv:text-muted">{split.rest}</Markdown>}
        </>
      ) : (
        markdown && <Markdown className="rv:px-3 rv:py-2">{markdown}</Markdown>
      )}
      {children && <div className="rv:space-y-1 rv:px-3 rv:py-2 rv:text-[12px] rv:text-muted">{children}</div>}
    </div>
  );
}

function Signature({ code, lang }: { code: string; lang: string }) {
  const language = (LANGUAGES as readonly string[]).includes(lang) ? (lang as Language) : null;
  const [tokens, setTokens] = useState<Tokens>(null);
  useEffect(() => {
    let current = true;
    if (language) void tokenize(code, language, true).then((found) => current && setTokens(found));
    return () => {
      current = false;
    };
  }, [code, language]);
  return (
    <pre className="rv:px-3 rv:py-2 rv:font-mono rv:text-[12.5px] rv:leading-5 rv:wrap-break-word rv:whitespace-pre-wrap">
      {tokens
        ? tokens.map((line, i) => (
            // oxlint-disable-next-line react-x/no-array-index-key -- lines of a fixed text
            <div key={i}>
              {line.map((token) => (
                <span key={token.offset} className="rv-tok" style={token.style as CSSProperties}>
                  {token.content}
                </span>
              ))}
            </div>
          ))
        : code}
    </pre>
  );
}
