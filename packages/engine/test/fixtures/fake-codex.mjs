#!/usr/bin/env node
// Stands in for the Codex CLI in tests: records how it was called, writes a canned answer where
// --output-last-message points, and prints canned JSONL events.
import { readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const prompt = readFileSync(0, "utf8");
const after = (flag) => args[args.indexOf(flag) + 1];
writeFileSync(
  process.env.FAKE_CODEX_LOG,
  JSON.stringify({
    args,
    prompt,
    cwd: process.cwd(),
    schema: JSON.parse(readFileSync(after("--output-schema"), "utf8")),
    githubToken: process.env.GITHUB_TOKEN ?? null,
  })
);
if (process.env.FAKE_CODEX_ANSWER) writeFileSync(after("--output-last-message"), process.env.FAKE_CODEX_ANSWER);
process.stdout.write(process.env.FAKE_CODEX_EVENTS ?? "");
process.exit(Number(process.env.FAKE_CODEX_EXIT ?? 0));
