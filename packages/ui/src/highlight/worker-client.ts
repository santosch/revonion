import type { Language } from "../model/language";
import type { TokenizeRequest } from "./highlight.worker";
import type { Token } from "./tokenizer";

// The page's side of the highlighting worker. The worker tokenizes one piece of code at a time,
// so the queue here decides what comes next: code on screen first, the most recently shown first
// (a new page goes before the one just left), then everything else in the order it was asked for.
// Code off screen waits a moment first: a page asks for all its code as it renders, and only
// learns a frame later which of it is on screen. Where no worker can run, code stays plain.

interface Job {
  code: string;
  lang: Language;
  /** 0 for code off screen; code on screen counts up, so the latest goes first. */
  urgency: number;
  askedAt: number;
  resolve: (tokens: Token[][] | null) => void;
}

const waiting = new Map<string, Job>();
let running: { id: number; job: Job } | null = null;
/** null once the worker can't run. */
let worker: Worker | null | undefined;
let lastId = 0;
let lastUrgency = 0;
let waking: ReturnType<typeof setTimeout> | undefined;

/** How long code off screen waits before the worker takes it, in milliseconds. */
const SETTLE_MS = 100;

const keyOf = (code: string, lang: Language) => `${lang}\u0000${code}`;

/** Every job there is ends without tokens. */
function giveUp() {
  worker?.terminate();
  worker = null;
  running?.job.resolve(null);
  running = null;
  for (const job of waiting.values()) job.resolve(null);
  waiting.clear();
}

function startWorker(): Worker | null {
  try {
    const started = new Worker(new URL("./highlight.worker.ts", import.meta.url), { type: "module" });
    started.onmessage = ({ data }: MessageEvent<{ id: number; tokens: Token[][] | null }>) => {
      if (running?.id !== data.id) return;
      running.job.resolve(data.tokens);
      running = null;
      next();
    };
    // The worker didn't load (e.g. a host's content policy forbids workers).
    started.onerror = giveUp;
    return started;
  } catch {
    return null;
  }
}

function next() {
  if (running || waiting.size === 0) return;
  worker ??= startWorker();
  if (!worker) return giveUp();
  let key: string | undefined;
  let job: Job | undefined;
  for (const [k, candidate] of waiting) {
    if (!job || candidate.urgency > job.urgency) [key, job] = [k, candidate];
  }
  const wait = job!.urgency === 0 ? job!.askedAt + SETTLE_MS - performance.now() : 0;
  if (wait > 0) {
    clearTimeout(waking);
    waking = setTimeout(next, wait);
    return;
  }
  waiting.delete(key!);
  running = { id: ++lastId, job: job! };
  const request: TokenizeRequest = { id: running.id, code: job!.code, lang: job!.lang };
  worker.postMessage(request);
}

/** Tokenizes code in the worker, once per piece of code (the caller keeps the result); `onScreen` puts it before code that isn't. */
export function tokenizeInWorker(code: string, lang: Language, onScreen: boolean): Promise<Token[][] | null> {
  if (worker === null) return Promise.resolve(null);
  return new Promise((resolve) => {
    waiting.set(keyOf(code, lang), {
      code,
      lang,
      urgency: onScreen ? ++lastUrgency : 0,
      askedAt: performance.now(),
      resolve,
    });
    next();
  });
}

/** Moves code that's still waiting to the front, now that it's on screen. */
export function hurry(code: string, lang: Language) {
  const job = waiting.get(keyOf(code, lang));
  if (!job) return;
  job.urgency = ++lastUrgency;
  next();
}
