import {
  AGENTS,
  RUNNERS,
  WRITING_STYLES,
  type Agent,
  type AnalysisSettings,
  type Runner,
  type WritingStyle,
} from "@revonion/schema";
import { readChoice, writePreference } from "@revonion/ui";
import { useState } from "react";

// How new reviews are made: where, by which agent, and how they're written. Remembered in this
// browser; the dashboard and a review's re-check both make reviews with them.

const RUNNER_KEY = "revonion:runner";
const STYLE_KEY = "revonion:style";
const AGENT_KEY = "revonion:agent";

export interface GenerationSettings {
  runner: Runner;
  setRunner: (runner: Runner) => void;
  agent: Agent;
  setAgent: (agent: Agent) => void;
  style: WritingStyle;
  setStyle: (style: WritingStyle) => void;
  /** What the server takes with a new review. */
  analysis: AnalysisSettings;
}

export function useGenerationSettings(): GenerationSettings {
  const [runner, setRunner] = useState<Runner>(() => readChoice(RUNNER_KEY, RUNNERS, "local"));
  const [style, setStyle] = useState<WritingStyle>(() => readChoice(STYLE_KEY, WRITING_STYLES, "ste"));
  const [agent, setAgent] = useState<Agent>(() => readChoice(AGENT_KEY, AGENTS, "claude-code"));
  return {
    runner,
    setRunner: (next) => {
      setRunner(next);
      writePreference(RUNNER_KEY, next);
    },
    agent,
    setAgent: (next) => {
      setAgent(next);
      writePreference(AGENT_KEY, next);
    },
    style,
    setStyle: (next) => {
      setStyle(next);
      writePreference(STYLE_KEY, next);
    },
    analysis: { style, agent },
  };
}
