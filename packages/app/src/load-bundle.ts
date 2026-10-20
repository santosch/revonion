import { parseBundle, type ReviewBundle } from "@onion-review/schema";

export type LoadResult = { ok: true; bundle: ReviewBundle; source: string } | { ok: false; error: string };

function fromJson(text: string, source: string): LoadResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: `${source} is not valid JSON.` };
  }
  const parsed = parseBundle(data);
  return parsed.ok
    ? { ok: true, bundle: parsed.value, source }
    : { ok: false, error: `${source} is not a valid review bundle:\n${parsed.error}` };
}

export async function loadFile(file: File): Promise<LoadResult> {
  return fromJson(await file.text(), file.name);
}

export async function loadUrl(url: string): Promise<LoadResult> {
  try {
    const response = await fetch(url);
    if (!response.ok) return { ok: false, error: `Loading ${url} failed: HTTP ${response.status}.` };
    return fromJson(await response.text(), url);
  } catch {
    return { ok: false, error: `Loading ${url} failed. Is the URL reachable from this page?` };
  }
}

export async function loadDemo(): Promise<LoadResult> {
  const { demoBundle } = await import("@onion-review/ui/demo");
  const parsed = parseBundle(demoBundle);
  return parsed.ok ? { ok: true, bundle: parsed.value, source: "demo" } : { ok: false, error: parsed.error };
}
