// Turns the Vite build (dist/web: index.html + one JS + one CSS file) into dist/viewer.html,
// a single file that works offline and when opened from disk.
import { readFile, writeFile } from "node:fs/promises";

const dist = new URL("../dist/", import.meta.url);
let html = await readFile(new URL("web/index.html", dist), "utf8");

const script = /<script type="module" crossorigin src="\/([^"]+)"><\/script>/.exec(html);
const style = /<link rel="stylesheet" crossorigin href="\/([^"]+)">/.exec(html);
if (!script?.[1] || !style?.[1]) throw new Error("Unexpected Vite output: expected one script and one stylesheet.");

const js = await readFile(new URL(`web/${script[1]}`, dist), "utf8");
const css = await readFile(new URL(`web/${style[1]}`, dist), "utf8");

// Inline code must not end its own element early. In scripts, `<!--` and `<script` also switch
// the HTML parser into an escaped mode in which `</script>` no longer closes the element, so a
// `<` before any of them becomes `\x3C`, which means the same in strings, regexes and templates.
const safeJs = js.replace(/<(?=!--|\/?script)/gi, "\\x3C");
const safeCss = css.replace(/<(?=\/style)/gi, "\\3C ");
html = html
  .replace(style[0], () => `<style>${safeCss}</style>`)
  .replace(script[0], () => `<script type="module">${safeJs}</script>`);

await writeFile(new URL("viewer.html", dist), html);
console.log(`dist/viewer.html: ${(html.length / 1024).toFixed(0)} kB`);
