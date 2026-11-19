import { chmodSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { CODEX_DEFAULT_MODEL, codexArgs, codexPrompt, codexRuntime, strictSchema } from "../src/ai/codex.ts";
import { ModelError, type ModelRequest } from "../src/ai/runtime.ts";

const FAKE = join(import.meta.dirname, "fixtures", "fake-codex.mjs");
chmodSync(FAKE, 0o755);

const request = (patch: Partial<ModelRequest> = {}): ModelRequest => ({
  pass: "investigate",
  system: "You review code.",
  prompt: "The diff…",
  schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
  explore: true,
  model: CODEX_DEFAULT_MODEL,
  effort: "max",
  ...patch,
});

const events = [
  { type: "thread.started", thread_id: "t" },
  { type: "item.completed", item: { type: "command_execution" } },
  {
    type: "turn.completed",
    usage: { input_tokens: 3000, cached_input_tokens: 1000, output_tokens: 70, reasoning_output_tokens: 30 },
  },
]
  .map((e) => JSON.stringify(e))
  .join("\n");

describe("the Codex command line", () => {
  it("runs read-only, without the user's config or the checkout's AGENTS.md, in the checkout", () => {
    const args = codexArgs(request(), "/repo", "/tmp/s.json", "/tmp/a.json");
    expect(args.slice(0, 3)).toEqual(["exec", "--sandbox", "read-only"]);
    for (const flag of ["--ephemeral", "--ignore-user-config", "--ignore-rules", "--json"])
      expect(args).toContain(flag);
    expect(args).toEqual(
      expect.arrayContaining(["--output-schema", "/tmp/s.json", "--output-last-message", "/tmp/a.json"])
    );
    expect(args).toEqual(expect.arrayContaining(["-c", "project_doc_max_bytes=0", "--cd", "/repo"]));
    // Codex has no "max" effort; without a model named, Codex uses its own.
    expect(args).toContain("model_reasoning_effort=xhigh");
    expect(args).not.toContain("--model");
    expect(codexArgs(request({ model: "gpt-5.5-codex" }), "/repo", "s", "a")).toEqual(
      expect.arrayContaining(["--model", "gpt-5.5-codex"])
    );
  });

  it("gives its commands only the basic environment, and a pass that doesn't read the repository no commands", () => {
    const reading = codexArgs(request(), "/repo", "s", "a");
    expect(reading).toEqual(expect.arrayContaining(["-c", "shell_environment_policy.inherit=core"]));
    expect(reading).not.toContain("--disable");
    const answering = codexArgs(request({ explore: false }), "/repo", "s", "a");
    expect(answering).toEqual(expect.arrayContaining(["--disable", "shell_tool", "--disable", "unified_exec"]));
  });

  it("puts the pass's instructions before its material, and says whether to read the repository", () => {
    expect(codexPrompt(request())).toMatch(
      /^<instructions>\nYou review code\.[\s\S]*commands that read the repository[\s\S]*<\/instructions>\n\nThe diff…$/
    );
    expect(codexPrompt(request({ explore: false }))).toContain("from the material below alone");
  });

  it("makes a schema strict: objects closed, every property required, no defaults", () => {
    expect(
      strictSchema({
        $schema: "http://json-schema.org/draft-07/schema#",
        type: "object",
        properties: {
          default: { type: "string", default: "" },
          list: { type: "array", items: { type: "object", properties: { a: { type: "number" } } } },
        },
        required: ["list"],
      })
    ).toEqual({
      type: "object",
      properties: {
        default: { type: "string" },
        list: {
          type: "array",
          items: {
            type: "object",
            properties: { a: { type: "number" } },
            required: ["a"],
            additionalProperties: false,
          },
        },
      },
      required: ["default", "list"],
      additionalProperties: false,
    });
  });
});

describe("running Codex", () => {
  const dir = mkdtempSync(join(tmpdir(), "revonion-codex-test-"));
  const log = join(dir, "call.json");
  afterEach(() => rmSync(log, { force: true }));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const runtime = (answer: string | undefined, exit = 0) =>
    codexRuntime({
      command: FAKE,
      env: {
        ...process.env,
        GITHUB_TOKEN: "ghp_secret",
        FAKE_CODEX_LOG: log,
        ...(answer !== undefined ? { FAKE_CODEX_ANSWER: answer } : {}),
        FAKE_CODEX_EVENTS: events,
        FAKE_CODEX_EXIT: String(exit),
      },
    });
  const call = () => JSON.parse(readFileSync(log, "utf8")) as Record<string, unknown>;

  it("sends the prompt on stdin with a strict schema and reports the answer and its tokens", async () => {
    const { output, run } = await runtime('{"ok":true}').run(request({ label: "Orders" }), dir);
    expect(output).toEqual({ ok: true });
    expect(run).toMatchObject({
      pass: "investigate",
      label: "Orders",
      model: "codex default",
      costUsd: 0,
      inputTokens: 2000,
      outputTokens: 100,
      cacheReadTokens: 1000,
      turns: 2,
    });
    expect(call()).toMatchObject({
      cwd: dir,
      githubToken: null,
      schema: { type: "object", required: ["ok"], additionalProperties: false },
    });
    expect(call().prompt).toContain("The diff…");
  });

  it("says why a run failed, and keeps its tokens", async () => {
    const failed = await runtime(undefined, 1)
      .run(request(), dir)
      .catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(ModelError);
    expect((failed as ModelError).message).toMatch(/^The investigate run failed \(exit code 1\)/);
    expect((failed as ModelError).run?.inputTokens).toBe(2000);
    await expect(runtime("not json").run(request(), dir)).rejects.toThrow("returned no structured answer");
  });

  it("says so when Codex isn't installed", async () => {
    await expect(codexRuntime({ command: join(dir, "no-codex") }).run(request(), dir)).rejects.toThrow(
      "isn't installed or not on the PATH"
    );
  });
});
