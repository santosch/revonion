import type { Group } from "@onion-review/schema";
import type { Tone } from "../primitives/Tag";

/** How each triage level looks and is called, everywhere in the UI. */
export const TRIAGE: Record<Group["triage"]["level"], { tone: Tone; label: string; short: string }> = {
  "verified-harmless": { tone: "harmless", label: "Harmless · proven", short: "Harmless" },
  "routine": { tone: "routine", label: "Routine", short: "Routine" },
  "needs-you": { tone: "needs", label: "Needs you", short: "Needs you" },
};
