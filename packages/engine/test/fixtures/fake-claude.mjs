#!/usr/bin/env node
// Stands in for Claude Code in tests: records how it was called and answers with a canned result.
import { readFileSync, writeFileSync } from "node:fs";

const prompt = readFileSync(0, "utf8");
writeFileSync(
  process.env.FAKE_CLAUDE_LOG,
  JSON.stringify({
    args: process.argv.slice(2),
    prompt,
    cwd: process.cwd(),
    apiKey: process.env.ANTHROPIC_API_KEY ?? null,
    nested: process.env.CLAUDECODE ?? null,
  })
);
process.stdout.write(process.env.FAKE_CLAUDE_OUTPUT ?? "");
process.exit(Number(process.env.FAKE_CLAUDE_EXIT ?? 0));
