import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadDotEnv } from "dotenv";

const analyzerRoot = fileURLToPath(new URL("../../", import.meta.url));
const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));

const candidateEnvFiles = [
  path.join(repoRoot, ".env.local"),
  path.join(repoRoot, ".env"),
  path.join(analyzerRoot, ".env.local"),
  path.join(analyzerRoot, ".env"),
];

let envLoaded = false;

export type AiProviderName = "ollama" | "workers-ai";

export type AiRuntimeConfig = {
  provider: AiProviderName;
  ollama: {
    baseUrl: string;
    model: string;
    numCtx: number;
  };
};

function parsePositiveIntegerEnv(name: string, defaultValue: number) {
  const rawValue = process.env[name];

  if (rawValue === undefined || rawValue.trim() === "") {
    return defaultValue;
  }

  const parsed = Number(rawValue);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${name}: ${rawValue}`);
  }

  return parsed;
}

export function loadAnalyzerEnv() {
  if (envLoaded) {
    return;
  }

  for (const envFile of candidateEnvFiles) {
    if (existsSync(envFile)) {
      loadDotEnv({ path: envFile, override: false });
    }
  }

  envLoaded = true;
}

export function requireEnv(name: string) {
  loadAnalyzerEnv();

  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing ${name}`);
  }

  return value;
}

export function getAiRuntimeConfig(): AiRuntimeConfig {
  loadAnalyzerEnv();

  const provider = (process.env.AI_PROVIDER ?? "ollama").trim() as AiProviderName;

  if (provider !== "ollama" && provider !== "workers-ai") {
    throw new Error(`Unsupported AI_PROVIDER: ${provider}`);
  }

  return {
    provider,
    ollama: {
      baseUrl: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434",
      model: process.env.OLLAMA_MODEL ?? "llama3.2",
      numCtx: parsePositiveIntegerEnv("OLLAMA_NUM_CTX", 8192),
    },
  };
}
