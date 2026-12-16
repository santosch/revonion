// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IconAction } from "../src/primitives/IconAction";
import { EditableText } from "../src/primitives/ReplyForm";

// One's own text changes in place: a pen opens the form where the text was, saving shows the new
// text, an unchanged one only closes it.

declare global {
  // oxlint-disable-next-line no-var -- how React finds out it runs in tests
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// The DOM here doesn't play animations; sliding ends at once.
MotionGlobalConfig.skipAnimations = true;

const step = (run: () => unknown) =>
  act(async () => {
    run();
  });

function Own({ saved }: { saved: string[] }) {
  const [text, setText] = useState("Looks good.");
  const [editing, setEditing] = useState(false);
  return (
    <article className="rv:group/item">
      {!editing && (
        <IconAction label="Edit" onClick={() => setEditing(true)} reveal>
          ✎
        </IconAction>
      )}
      <EditableText
        editing={editing}
        text={text}
        placeholder="Your text"
        onSave={(body) => {
          saved.push(body);
          setText(body);
        }}
        onClose={() => setEditing(false)}
      >
        <p>{text}</p>
      </EditableText>
    </article>
  );
}

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const typeInto = (area: HTMLTextAreaElement, text: string) => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, text);
  area.dispatchEvent(new Event("input", { bubbles: true }));
};
const button = (name: string) =>
  [...host.querySelectorAll("button")].find(
    (b) => b.getAttribute("aria-label") === name || b.textContent?.startsWith(name)
  )!;

describe("a text of one's own", () => {
  it("opens as a form where it was, starting from it, and shows the saved text", async () => {
    const saved: string[] = [];
    await step(() => root.render(<Own saved={saved} />));
    expect(button("Edit").dataset.rvTip).toBe("Edit");
    await step(() => button("Edit").click());
    const area = host.querySelector("textarea")!;
    expect(area.value).toBe("Looks good.");
    expect(host.querySelector("p")).toBeNull();
    await step(() => typeInto(area, "Looks good, one nit."));
    await step(() => button("Save").click());
    await step(() => undefined);
    expect(saved).toEqual(["Looks good, one nit."]);
    expect(host.querySelector("textarea")).toBeNull();
    expect(host.querySelector("p")?.textContent).toBe("Looks good, one nit.");
  });

  it("closes without saving when nothing changed", async () => {
    const saved: string[] = [];
    await step(() => root.render(<Own saved={saved} />));
    await step(() => button("Edit").click());
    await step(() => button("Save").click());
    expect(saved).toEqual([]);
    expect(host.querySelector("textarea")).toBeNull();
  });
});
