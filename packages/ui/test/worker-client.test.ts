import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A worker that only records what it was asked to tokenize; the test answers for it.
class FakeWorker {
  static last: FakeWorker | null = null;
  asked: { id: number; code: string }[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor() {
    FakeWorker.last = this;
  }

  postMessage(request: { id: number; code: string }) {
    this.asked.push(request);
  }

  terminate() {}

  /** Finishes the job it's on. */
  answer() {
    const request = this.asked.at(-1)!;
    this.onmessage?.({ data: { id: request.id, tokens: [[{ content: request.code, offset: 0 }]] } });
  }
}

async function client() {
  vi.resetModules();
  return import("../src/highlight/worker-client");
}

const order = () => FakeWorker.last!.asked.map((r) => r.code);

describe("the highlighting worker's queue", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("Worker", FakeWorker);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("does code on screen first, the most recently shown first", async () => {
    const { tokenizeInWorker } = await client();
    void tokenizeInWorker("first", "typescript", true);
    void tokenizeInWorker("off screen", "typescript", false);
    void tokenizeInWorker("old page", "typescript", true);
    void tokenizeInWorker("new page", "typescript", true);
    for (let i = 0; i < 3; i++) FakeWorker.last!.answer();
    await vi.advanceTimersByTimeAsync(200);
    expect(order()).toEqual(["first", "new page", "old page", "off screen"]);
  });

  it("lets code off screen wait a moment, so code found on screen meanwhile goes first", async () => {
    const { tokenizeInWorker, hurry } = await client();
    const big = tokenizeInWorker("big file below", "yaml", false);
    void tokenizeInWorker("small file on top", "typescript", false);
    hurry("small file on top", "typescript");
    FakeWorker.last!.answer();
    await vi.advanceTimersByTimeAsync(200);
    expect(order()).toEqual(["small file on top", "big file below"]);
    FakeWorker.last!.answer();
    expect(await big).toEqual([[{ content: "big file below", offset: 0 }]]);
  });

  it("leaves code plain when the worker can't load", async () => {
    const { tokenizeInWorker } = await client();
    const tokens = tokenizeInWorker("code", "typescript", true);
    FakeWorker.last!.onerror?.();
    expect(await tokens).toBeNull();
    expect(await tokenizeInWorker("more code", "typescript", true)).toBeNull();
  });
});
