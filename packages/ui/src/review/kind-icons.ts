import type { Question } from "@onion-review/schema";
import {
  Fingerprint,
  FlaskConical,
  MessageSquareReply,
  Shapes,
  ShieldAlert,
  Target,
  type LucideIcon,
} from "lucide-react";

/** The icon for each kind of decision. */
export const KIND_ICON: Record<Question["kind"], LucideIcon> = {
  scope: Target,
  risk: ShieldAlert,
  pattern: Shapes,
  atypical: Fingerprint,
  evidence: FlaskConical,
  feedback: MessageSquareReply,
};
