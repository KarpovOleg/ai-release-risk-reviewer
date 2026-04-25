import { z } from "zod";
import type { AiGenerateTextResponse, AiMessage, AiProvider } from "./provider.js";

export type StructuredOutputAttempt = {
  attempt: number;
  rawOutputText: string;
  rawResponseJson: string | null;
  parseError: string | null;
  validationError: string | null;
};

export type GenerateStructuredOutputRequest<TOutput> = {
  provider: AiProvider;
  schema: z.ZodType<TOutput>;
  schemaName: string;
  userPrompt: string;
  systemPrompt?: string;
  outputContract: string;
  model?: string;
  temperature?: number;
  maxOutputTokens?: number;
  repairParsedJson?: (parsedJson: unknown) => unknown;
  validateValue?: (value: TOutput) => string | null;
};

export type GenerateStructuredOutputResult<TOutput> = {
  provider: string;
  model: string;
  finishReason: string | null;
  value: TOutput;
  rawOutputText: string;
  rawResponseJson: string | null;
  attempts: StructuredOutputAttempt[];
};

export class StructuredOutputError extends Error {
  constructor(
    message: string,
    readonly attempts: StructuredOutputAttempt[],
  ) {
    super(message);
    this.name = "StructuredOutputError";
  }
}

function stripJsonCodeFence(rawOutputText: string) {
  const trimmed = rawOutputText.trim();
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);

  if (fencedMatch) {
    return fencedMatch[1].trim();
  }

  return trimmed;
}

function formatZodError(error: z.ZodError) {
  return error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "<root>";
      return `${path}: ${issue.message}`;
    })
    .join("; ");
}

function buildMessages<TOutput>(
  request: GenerateStructuredOutputRequest<TOutput>,
  retryContext?: {
    previousResponse: AiGenerateTextResponse;
    parseError: string | null;
    validationError: string | null;
  },
): AiMessage[] {
  const systemInstructions = [
    request.systemPrompt?.trim(),
    "Return exactly one valid JSON object and no surrounding prose or markdown.",
    "Do not wrap the JSON in code fences.",
    `The JSON must satisfy the ${request.schemaName} contract below.`,
    request.outputContract.trim(),
  ]
    .filter(Boolean)
    .join("\n\n");

  const userInstructions = [
    request.userPrompt.trim(),
    retryContext
      ? [
          "Your previous reply was invalid. Retry once and return only corrected JSON.",
          "Preserve the valid fields from your previous JSON reply and add or correct only the missing or invalid fields.",
          "Do not omit any required top-level or nested keys on retry.",
          "If the schema includes arrays of objects, every object must include all required fields.",
          retryContext.parseError ? `JSON parse error: ${retryContext.parseError}` : null,
          retryContext.validationError ? `Schema validation error: ${retryContext.validationError}` : null,
          `Previous raw reply:\n${retryContext.previousResponse.rawOutputText}`,
        ]
          .filter(Boolean)
          .join("\n")
      : null,
  ]
    .filter(Boolean)
    .join("\n\n");

  return [
    { role: "system", content: systemInstructions },
    { role: "user", content: userInstructions },
  ];
}

function parseAndValidate<TOutput>(request: GenerateStructuredOutputRequest<TOutput>, rawOutputText: string) {
  const normalizedText = stripJsonCodeFence(rawOutputText);
  let parsedJson: unknown;

  try {
    parsedJson = JSON.parse(normalizedText);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown JSON parse error";
    return {
      success: false as const,
      parseError: message,
      validationError: null,
    };
  }

  const repairedJson = request.repairParsedJson ? request.repairParsedJson(parsedJson) : parsedJson;
  const validationResult = request.schema.safeParse(repairedJson);

  if (!validationResult.success) {
    return {
      success: false as const,
      parseError: null,
      validationError: formatZodError(validationResult.error),
    };
  }

  return {
    success: true as const,
    value: validationResult.data,
  };
}

export async function generateStructuredOutput<TOutput>(
  request: GenerateStructuredOutputRequest<TOutput>,
): Promise<GenerateStructuredOutputResult<TOutput>> {
  const attempts: StructuredOutputAttempt[] = [];
  let retryContext:
    | {
        previousResponse: AiGenerateTextResponse;
        parseError: string | null;
        validationError: string | null;
      }
    | undefined;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const response = await request.provider.generateText({
      messages: buildMessages(request, retryContext),
      model: request.model,
      responseFormat: "json",
      temperature: request.temperature,
      maxOutputTokens: request.maxOutputTokens,
    });
    const validation = parseAndValidate(request, response.rawOutputText);

    if (validation.success) {
      const customValidationError = request.validateValue ? request.validateValue(validation.value) : null;

      if (customValidationError) {
        attempts.push({
          attempt,
          rawOutputText: response.rawOutputText,
          rawResponseJson: response.rawResponseJson,
          parseError: null,
          validationError: customValidationError,
        });

        retryContext = {
          previousResponse: response,
          parseError: null,
          validationError: customValidationError,
        };

        continue;
      }

      attempts.push({
        attempt,
        rawOutputText: response.rawOutputText,
        rawResponseJson: response.rawResponseJson,
        parseError: null,
        validationError: null,
      });

      return {
        provider: response.provider,
        model: response.model,
        finishReason: response.finishReason,
        value: validation.value,
        rawOutputText: response.rawOutputText,
        rawResponseJson: response.rawResponseJson,
        attempts,
      };
    }

    attempts.push({
      attempt,
      rawOutputText: response.rawOutputText,
      rawResponseJson: response.rawResponseJson,
      parseError: validation.parseError,
      validationError: validation.validationError,
    });

    retryContext = {
      previousResponse: response,
      parseError: validation.parseError,
      validationError: validation.validationError,
    };
  }

  throw new StructuredOutputError("Model output did not produce valid structured JSON after one retry", attempts);
}
