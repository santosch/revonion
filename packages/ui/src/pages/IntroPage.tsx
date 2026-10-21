import type { LayerId } from "@onion-review/schema";
import { ArchitectureIntro } from "./ArchitectureIntro";
import { BigPictureIntro } from "./BigPictureIntro";
import { DetailsIntro } from "./DetailsIntro";

/** The first page of a layer: its explanation and overview. */
export function IntroPage({ layer }: { layer: LayerId }) {
  if (layer === "big-picture") return <BigPictureIntro />;
  if (layer === "architecture") return <ArchitectureIntro />;
  return <DetailsIntro />;
}
