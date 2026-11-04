// Turns the Vite build (dist/web: index.html, one JS and one CSS file, and the highlighting worker)
// into dist/viewer.html, a single file that works offline and when opened from disk.
import { readdir, readFile, writeFile } from "node:fs/promises";

const dist = new URL("../dist/", import.meta.url);
let html = await readFile(new URL("web/index.html", dist), "utf8");

const script = /<script type="module" crossorigin src="\/([^"]+)"><\/script>/.exec(html);
const style = /<link rel="stylesheet" crossorigin href="\/([^"]+)">/.exec(html);
if (!script?.[1] || !style?.[1]) throw new Error("Unexpected Vite output: expected one script and one stylesheet.");

let js = await readFile(new URL(`web/${script[1]}`, dist), "utf8");
const css = await readFile(new URL(`web/${style[1]}`, dist), "utf8");

// Inline code must not end its own element early. In scripts, `<!--` and `<script` also switch
// the HTML parser into an escaped mode in which `</script>` no longer closes the element, so a
// `<` before any of them becomes `\x3C`, which means the same in strings, regexes and templates.
const safeJs = (code: string) => code.replace(/<(?=!--|\/?script)/gi, "\\x3C");
const safeCss = css.replace(/<(?=\/style)/gi, "\\3C ");

// Each worker (one file each, see vite.config.ts) goes into the page as a script the browser
// doesn't run; the page starts the worker from that script's text instead of from a file.
const workers: string[] = [];
const assets = await readdir(new URL("web/assets/", dist));
for (const name of assets.filter((file) => file.endsWith(".js") && `assets/${file}` !== script[1])) {
  const id = `revonion-worker-${workers.length}`;
  const reference = new RegExp(
    String.raw`new URL\(([\x60'"])/assets/${name.replaceAll(".", "\\.")}\1,\s*(?:\x60\x60\+)?import\.meta\.url\)`,
    "g"
  );
  const found = js.match(reference)?.length ?? 0;
  if (found !== 1) throw new Error(`Unexpected Vite output: expected one reference to ${name}, found ${found}.`);
  js = js.replace(
    reference,
    () =>
      `URL.createObjectURL(new Blob([document.getElementById(${JSON.stringify(id)}).textContent],{type:"text/javascript"}))`
  );
  const code = await readFile(new URL(`web/assets/${name}`, dist), "utf8");
  workers.push(`<script type="text/plain" id="${id}">${safeJs(code)}</script>`);
}

html = html
  .replace(style[0], () => `<style>${safeCss}</style>`)
  .replace(script[0], () => `${workers.join("")}<script type="module">${safeJs(js)}</script>`);

await writeFile(new URL("viewer.html", dist), html);
console.log(`dist/viewer.html: ${(html.length / 1024).toFixed(0)} kB`);
