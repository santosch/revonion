import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { onionReviewHome } from "@onion-review/engine";
import { CHANGE_HEADER, cookieName } from "@onion-review/service";

// The running `onion-review serve`, written down so `onion-review` can reuse it and
// `onion-review stop` can find it. It holds the launch key, so only this user may read it.

export interface ServerRecord {
  pid: number;
  port: number;
  key: string;
}

export const recordPath = () => join(onionReviewHome(), "server.json");

export async function writeRecord(record: ServerRecord): Promise<void> {
  const path = recordPath();
  await mkdir(dirname(path), { recursive: true });
  // Written aside and moved in, so a reader never sees half of it.
  const partial = `${path}.${process.pid}`;
  await writeFile(partial, JSON.stringify(record), { mode: 0o600 });
  await rename(partial, path);
}

export async function readRecord(): Promise<ServerRecord | null> {
  try {
    const data = JSON.parse(await readFile(recordPath(), "utf8")) as Partial<ServerRecord>;
    const { pid, port, key } = data;
    return typeof pid === "number" && typeof port === "number" && typeof key === "string" ? { pid, port, key } : null;
  } catch {
    return null;
  }
}

/** Removes the record if it is this server's (another may have started since). */
export async function removeRecord(pid: number): Promise<void> {
  if ((await readRecord())?.pid === pid) await rm(recordPath(), { force: true });
}

/** The link `serve` prints: it carries the key. */
export const keyLink = ({ port, key }: ServerRecord) => `http://127.0.0.1:${port}/?key=${key}`;

/** Asks the recorded server, with its key, as the app would. */
function ask({ port, key }: ServerRecord, path: string, init: RequestInit = {}) {
  return fetch(`http://127.0.0.1:${port}${path}`, {
    ...init,
    headers: { cookie: `${cookieName(port)}=${key}`, [CHANGE_HEADER]: "1" },
    signal: AbortSignal.timeout(2000),
  });
}

/** Whether the recorded server is up and still takes its key (and isn't some other program). */
export async function isUp(record: ServerRecord): Promise<boolean> {
  try {
    const response = await ask(record, "/api/ping");
    return response.ok && ((await response.json()) as { ok?: unknown }).ok === true;
  } catch {
    return false;
  }
}

/** A link that opens the app once: a one-time code instead of the key (which then isn't on a command line). */
export async function launchLink(record: ServerRecord): Promise<string> {
  const response = await ask(record, "/api/launch-codes", { method: "POST" });
  if (!response.ok) throw new Error(`The server answered ${response.status}.`);
  const { code } = (await response.json()) as { code: string };
  return `http://127.0.0.1:${record.port}/?code=${code}`;
}
