import { spawn, type ChildProcess } from "node:child_process";

// A language server, spoken to over its standard input and output (JSON-RPC with Content-Length
// headers, as the Language Server Protocol has it). Only what asking a server about code needs:
// requests with a time limit, notifications, and answers to the server's own requests.

export class LspError extends Error {}

export interface LanguageServer {
  request<T = unknown>(method: string, params: unknown): Promise<T>;
  notify(method: string, params: unknown): void;
  /** Says goodbye if it can, and ends the process in any case. */
  close(): Promise<void>;
}

/** Starts `command` as a language server in `cwd`. Rejects when it can't be started. */
export function startLanguageServer(
  command: string,
  args: string[],
  { cwd, timeoutMs = 30_000, settings }: { cwd: string; timeoutMs?: number; settings?: unknown }
): Promise<LanguageServer> {
  return new Promise((started, failed) => {
    let child: ChildProcess;
    try {
      child = spawn(command, args, { cwd, stdio: ["pipe", "pipe", "ignore"] });
    } catch (error) {
      failed(error instanceof Error ? error : new LspError(String(error)));
      return;
    }
    let ended: Error | null = null;
    const pending = new Map<number, { done: (value: unknown) => void; fail: (error: Error) => void }>();
    const endAll = (error: Error) => {
      ended ??= error;
      for (const { fail } of pending.values()) fail(ended);
      pending.clear();
    };
    child.once("error", (error) => {
      endAll(error);
      failed(error);
    });
    child.once("exit", (code, signal) => endAll(new LspError(`The language server stopped (${signal ?? code}).`)));
    child.stdin?.on("error", () => {});

    const send = (message: object) => {
      if (ended) return;
      const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...message }));
      child.stdin?.write(`Content-Length: ${body.length}\r\n\r\n`);
      child.stdin?.write(body);
    };

    let buffer = Buffer.alloc(0);
    child.stdout?.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const headerEnd = buffer.indexOf("\r\n\r\n");
        if (headerEnd < 0) return;
        const length = Number(/content-length: *(\d+)/i.exec(buffer.subarray(0, headerEnd).toString())?.[1]);
        if (!Number.isFinite(length)) {
          endAll(new LspError("The language server sent a message without its length."));
          child.kill();
          return;
        }
        if (buffer.length < headerEnd + 4 + length) return;
        const body = buffer.subarray(headerEnd + 4, headerEnd + 4 + length).toString("utf8");
        buffer = buffer.subarray(headerEnd + 4 + length);
        let message: {
          id?: number | string;
          method?: string;
          params?: unknown;
          result?: unknown;
          error?: { message?: string };
        };
        try {
          message = JSON.parse(body) as typeof message;
        } catch {
          continue;
        }
        if (message.method !== undefined && message.id !== undefined) {
          // A request of the server's: its configuration gets the settings (a section's part of them,
          // for a section), anything else nothing.
          const items = (message.params as { items?: { section?: string }[] } | undefined)?.items ?? [];
          send({
            id: message.id,
            result:
              message.method === "workspace/configuration"
                ? items.map(({ section }) => (section ? sectionOf(settings, section) : (settings ?? {})))
                : null,
          });
        } else if (message.method === undefined && typeof message.id === "number") {
          const waiting = pending.get(message.id);
          pending.delete(message.id);
          if (message.error) waiting?.fail(new LspError(message.error.message ?? "The language server failed."));
          else waiting?.done(message.result);
        }
      }
    });

    let nextId = 1;
    const server: LanguageServer = {
      request: <T>(method: string, params: unknown) =>
        new Promise<T>((done, fail) => {
          if (ended) return fail(ended);
          const id = nextId++;
          const timer = setTimeout(() => {
            pending.delete(id);
            fail(new LspError(`The language server didn't answer ${method} in time.`));
          }, timeoutMs);
          pending.set(id, {
            done: (value) => {
              clearTimeout(timer);
              done(value as T);
            },
            fail: (error) => {
              clearTimeout(timer);
              fail(error);
            },
          });
          send({ id, method, params });
        }),
      notify: (method, params) => send({ method, params }),
      close: async () => {
        if (!ended) {
          await Promise.race([server.request("shutdown", null).catch(() => {}), delay(2000)]);
          server.notify("exit", null);
        }
        await Promise.race([new Promise((done) => child.once("exit", done)), delay(1000)]);
        if (child.exitCode === null) child.kill("SIGKILL");
      },
    };
    child.once("spawn", () => started(server));
  });
}

const delay = (ms: number) => new Promise((done) => setTimeout(done, ms).unref());

/** A dotted section of settings ("typescript.inlayHints"), or null when there's none. */
function sectionOf(settings: unknown, section: string): unknown {
  let value = settings;
  for (const key of section.split(".")) {
    value = value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
  }
  return value ?? null;
}
