import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { onionReviewHome } from "@onion-review/engine";

// The running `onion-review serve`, written down so `onion-review` can reuse it and
// `onion-review stop` can find it. It holds the launch key, so only this user may read it.

export interface ServerRecord {
  pid: number;
  port: number;
  key: string;
}

export const recordPath = () => join(onionReviewHome(), "server.json");

export async function writeRecord(record: ServerRecord): Promise<void> {
  await mkdir(dirname(recordPath()), { recursive: true });
  await writeFile(recordPath(), JSON.stringify(record), { mode: 0o600 });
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

/** The link that opens the app on this server. */
export const appLink = ({ port, key }: ServerRecord) => `http://127.0.0.1:${port}/?key=${key}`;

/** Whether the recorded server is up and still takes its key (and isn't some other program). */
export async function isUp(record: ServerRecord): Promise<boolean> {
  try {
    const response = await fetch(appLink(record), { redirect: "manual", signal: AbortSignal.timeout(2000) });
    return response.status === 303;
  } catch {
    return false;
  }
}
