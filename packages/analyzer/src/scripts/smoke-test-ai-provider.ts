import { z } from "zod";
import { createAiProviderFromEnv } from "../ai/factory.js";
import { generateStructuredOutput, StructuredOutputError } from "../ai/structured-output.js";
import { getAiRuntimeConfig, loadAnalyzerEnv } from "../config/env.js";

const smokeTestResponseSchema = z.object({
  status: z.literal("ok"),
  answer: z.literal("pong"),
  model_family: z.string().min(1),
});

async function main() {
  loadAnalyzerEnv();

  const config = getAiRuntimeConfig();
  const provider = createAiProviderFromEnv();
  const result = await generateStructuredOutput({
    provider,
    schema: smokeTestResponseSchema,
    schemaName: "SmokeTestResponse",
    outputContract: [
      'Return a JSON object with exactly these keys:',
      '- "status": the exact string "ok"',
      '- "answer": the exact string "pong"',
      '- "model_family": a short string naming the model family',
    ].join("\n"),
    userPrompt: 'Reply with strict JSON only. Status must be "ok" and answer must be "pong".',
    systemPrompt: `Use the configured AI provider (${config.provider}) and follow the output contract exactly.`,
    temperature: 0,
    maxOutputTokens: 120,
  });

  console.log(`Provider: ${result.provider}`);
  console.log(`Model: ${result.model}`);
  if (config.provider === "ollama") {
    console.log(`OLLAMA_BASE_URL: ${config.ollama.baseUrl}`);
    console.log(`OLLAMA_MODEL: ${config.ollama.model}`);
    console.log(`OLLAMA_NUM_CTX: ${config.ollama.numCtx}`);
  }
  console.log(`Attempts: ${result.attempts.length}`);
  console.log("Validated JSON:");
  console.log(JSON.stringify(result.value, null, 2));
  console.log("Raw model output:");
  console.log(result.rawOutputText);
}

main().catch((error) => {
  if (error instanceof StructuredOutputError) {
    console.error(error.message);
    console.error("Invalid output attempts:");
    console.error(JSON.stringify(error.attempts, null, 2));
  } else {
    console.error(error instanceof Error ? error.message : error);
  }

  process.exitCode = 1;
});
