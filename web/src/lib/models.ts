import { defaultModel, type Agent, type Kind } from "./factory";

export const editorModel = "gpt-6.3-astra";

// Shortlist from Factory listModels and AI Gateway /v1/models. The two
// providers use different IDs even when they serve the same model.
const models = [
  ["GPT-6.3 Astra", editorModel, "openai/gpt-6.3-astra"],
  ["GPT-6.3 Astra Fast", "gpt-6.3-astra-fast", "openai/gpt-6.3-astra-fast"],
  ["GPT-6.2 Sol", "gpt-6.2-sol", "openai/gpt-6.2-sol"],
  ["GPT-5.4 Mini", "gpt-5.4-mini", "openai/gpt-5.4-mini"],
  ["GPT-5 Mini", "", "openai/gpt-5-mini"],
  ["Claude Opus 5.5", "claude-opus-5-5", "anthropic/claude-opus-5.5"],
  ["Claude Sonnet 5.5", "claude-sonnet-5-5", "anthropic/claude-sonnet-5.5"],
  ["Claude Haiku 5.5", "claude-haiku-5-5", "anthropic/claude-haiku-5.5"],
  ["Gemini 3.8 Flash", "gemini-3.8-flash", "google/gemini-3.8-flash"],
] as const;

export function modelOptions(kind: Kind) {
  return models
    .map(([name, droid, gateway]) => ({
      name,
      id: kind === "droid" ? droid : gateway,
    }))
    .filter(({ id }) => id);
}

export function modelForKind(agent: Agent, kind: Kind) {
  if (kind === "person") return "";
  if (kind === "droid") {
    // Older orb edits could leave a Gateway ID on a Factory agent.
    if (agent.model === "openai/gpt-5-mini") return "gpt-5.4-mini";
    const mapped = models.find(([, , gateway]) => gateway === agent.model);
    if (mapped?.[1]) return mapped[1];
  }
  if (agent.model && (agent.kind === "droid") === (kind === "droid"))
    return agent.model;
  const match = models.find(
    ([, droid, gateway]) =>
      agent.model && agent.model === (agent.kind === "droid" ? droid : gateway),
  );
  return (
    match?.[kind === "droid" ? 1 : 2] ||
    (kind === "droid" && agent.operation === "edit"
      ? editorModel
      : defaultModel(kind))
  );
}
