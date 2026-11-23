// The few HTML tags comments on GitHub use for structure, as real elements: `<details>` with its
// `<summary>` (GitHub folds it, and so does Revonion's own text on a decision), simple inline tags
// (`<code>`, `<br>`, `<b>`…) and links (`<a href>`) that bots and PR templates write. Nothing else
// of HTML is rendered: other tags stay text, and no attribute is taken over but a link's address
// (checked like any link's), so text anyone wrote can't bring in markup.

/** A Markdown syntax tree node, as far as this needs to know it. */
interface Node {
  type: string;
  value?: string;
  children?: Node[];
  data?: { hName?: string; hProperties?: Record<string, unknown> };
}

const DETAILS = /^<details(\s+open)?\s*>\s*(?:<summary>([\s\S]*?)<\/summary>)?$/i;
const DETAILS_END = /^<\/details>$/i;
const BREAK = /^<br\s*\/?>$/i;
const OPEN = /^<([a-z]+)>$/i;
/** A link: only its address is taken (and checked like any link's), not its other attributes. */
const LINK = /^<a\b[^>]*?\shref="([^"]*)"[^>]*>$/i;
const LINK_END = /^<\/a>$/i;
const INLINE = new Set(["b", "strong", "i", "em", "code", "kbd", "sub", "sup", "s", "del", "ins", "mark", "u"]);
const COMMENT = /^<!--[\s\S]*?-->$/;
const RULE = /^<hr\s*\/?>$/i;
/** Where Markdown has blocks (paragraphs, lists…), not text: HTML there is an HTML block. */
const BLOCKS = new Set(["root", "blockquote", "listItem", "footnoteDefinition"]);

const html = (node: Node | undefined) => (node?.type === "html" ? (node.value ?? "").trim() : null);

/** Text without tags (a summary's). */
const plain = (text: string) => text.replace(/<[^>]*>/g, "").trim();

/** Where the tag opened at `from` closes among the siblings, minding the same tag nested inside. */
function closing(siblings: Node[], from: number, opens: (value: string) => boolean, closes: RegExp): number {
  let depth = 0;
  for (let i = from + 1; i < siblings.length; i++) {
    const value = html(siblings[i]);
    if (value === null) continue;
    if (opens(value)) depth++;
    else if (closes.test(value) && depth-- === 0) return i;
  }
  return -1;
}

/**
 * An HTML block as Markdown blocks: its text and tags as paragraphs (their tags are then taken
 * like any), a rule for `<hr>`, nothing for comments. Folding tags stay as they are, for pairing.
 */
function asBlocks(node: Node): Node[] {
  const value = html(node);
  if (value === null || DETAILS.test(value) || DETAILS_END.test(value)) return [node];
  const parts = value.split(/(<!--[\s\S]*?-->|<[^>]+>)/).filter((part) => part !== "");
  const blocks: Node[] = [];
  let line: Node[] = [];
  const end = () => {
    if (line.some((n) => n.type === "html" || n.value?.trim())) blocks.push({ type: "paragraph", children: line });
    line = [];
  };
  for (const part of parts) {
    if (COMMENT.test(part)) continue;
    if (RULE.test(part)) {
      end();
      blocks.push({ type: "thematicBreak" });
    } else line.push(part.startsWith("<") ? { type: "html", value: part } : { type: "text", value: part });
  }
  end();
  return blocks;
}

function transform(parent: Node) {
  if (!parent.children) return;
  const block = BLOCKS.has(parent.type) || parent.data?.hName === "details";
  const children = block
    ? parent.children.flatMap(asBlocks)
    : parent.children.filter((child) => !COMMENT.test(html(child) ?? ""));
  const result: Node[] = [];
  for (let i = 0; i < children.length; i++) {
    const node = children[i]!;
    const value = html(node);
    if (value !== null) {
      const details = DETAILS.exec(value);
      const end = details ? closing(children, i, (v) => DETAILS.test(v), DETAILS_END) : -1;
      if (details && end >= 0) {
        const summary =
          details[2] === undefined ? [] : [element("summary", [{ type: "text", value: plain(details[2]) }])];
        const folded = element(
          "details",
          [...summary, ...children.slice(i + 1, end)],
          details[1] ? { open: true } : undefined
        );
        transform(folded);
        result.push(folded);
        i = end;
        continue;
      }
      if (BREAK.test(value)) {
        result.push({ type: "break" });
        continue;
      }
      const link = LINK.exec(value);
      const linkEnd = link ? closing(children, i, (v) => LINK.test(v), LINK_END) : -1;
      if (link && linkEnd >= 0) {
        const wrapped = element("a", children.slice(i + 1, linkEnd), { href: link[1] });
        transform(wrapped);
        result.push(wrapped);
        i = linkEnd;
        continue;
      }
      const tag = OPEN.exec(value)?.[1]?.toLowerCase();
      if (tag && INLINE.has(tag)) {
        const closes = new RegExp(`^</${tag}>$`, "i");
        const at = closing(children, i, (v) => OPEN.exec(v)?.[1]?.toLowerCase() === tag, closes);
        if (at >= 0) {
          const wrapped = element(tag, children.slice(i + 1, at));
          transform(wrapped);
          result.push(wrapped);
          i = at;
          continue;
        }
      }
      // A closing tag without its opening one, or any other tag: stays as it is (shown as text).
    }
    transform(node);
    result.push(node);
  }
  parent.children = result;
}

function element(tag: string, children: Node[], properties?: Record<string, unknown>): Node {
  return { type: "element", children, data: { hName: tag, ...(properties ? { hProperties: properties } : {}) } };
}

/** The remark plugin. */
export function remarkSafeHtml() {
  return (tree: Node) => transform(tree);
}
