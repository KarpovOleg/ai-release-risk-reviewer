import { getAiRuntimeConfig } from "../config/env.js";
import { OllamaProvider } from "./ollama-provider.js";
import type { AiProvider } from "./provider.js";

export function createAiProviderFromEnv(): AiProvider {
  const config = getAiRuntimeConfig();

  switch (config.provider) {
    case "ollama":
      return new OllamaProvider(config.ollama);
    case "workers-ai":
      throw new Error("AI_PROVIDER=workers-ai is not implemented yet. Use AI_PROVIDER=ollama for local analysis.");
    default:
      throw new Error(`Unsupported AI provider: ${String(config.provider)}`);
  }
}
