import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "../src/primitives/Markdown";

const text = [
  "![chart](https://tracker.example/pixel.png)",
  "",
  "![upload](https://github.com/user-attachments/assets/1.png)",
  "",
  "[![badge](https://img.example/badge.svg)](https://ci.example/run)",
].join("\n");

describe("Markdown others wrote", () => {
  it("shows images from GitHub, and those from elsewhere as links that load nothing", () => {
    const html = renderToStaticMarkup(<Markdown from="others">{text}</Markdown>);
    expect(html).toContain('src="https://github.com/user-attachments/assets/1.png"');
    expect(html).not.toMatch(/<img[^>]+(tracker|img)\.example/);
    expect(html).toContain(
      '<a href="https://tracker.example/pixel.png" target="_blank" rel="noreferrer">Image: chart</a>'
    );
    expect(html).toContain('<a href="https://ci.example/run" target="_blank" rel="noreferrer">Image: badge</a>');
  });

  it("shows every image in the review's own texts", () => {
    const html = renderToStaticMarkup(<Markdown>{text}</Markdown>);
    expect(html).toMatch(/<img[^>]+tracker\.example/);
  });
});
