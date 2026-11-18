import type { Group } from "@revonion/schema";
import type { Tone } from "../primitives/Tag";

/** How each triage level looks and is called, everywhere in the UI. */
export const TRIAGE: Record<Group["triage"]["level"], { tone: Tone; label: string }> = {
  "verified-harmless": { tone: "harmless", label: "Harmless · proven" },
  "routine": { tone: "routine", label: "Routine" },
  "trivial": { tone: "trivial", label: "Routine · trivial" },
  "needs-you": { tone: "needs", label: "Needs you" },
};
