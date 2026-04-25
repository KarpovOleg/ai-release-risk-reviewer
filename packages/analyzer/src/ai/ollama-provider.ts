import { URL } from "node:url";
import type { AiGenerateTextRequest, AiGenerateTextResponse, AiProvider } from "./provider.js";

type OllamaChatRequest = {
  model: string;
  messages: Array<{
    role: string;
    content: string;
  }>;
  stream: false;
  format?: "json";
  keep_alive?: string;
  options?: {
    temperature?: number;
    num_predict?: number;
    num_ctx: number;
  };
};

type OllamaChatResponse = {
  model?: string;
  message?: {
    role?: string;
    content?: string;
  };
  done_reason?: string | null;
};

export type OllamaProviderConfig = {
  baseUrl: string;
  model: string;
  numCtx: number;
};

function normalizeBaseUrl(baseUrl: string) {
  return baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
}

const ollamaTransportRetryDelayMs = 750;
const ollamaTransportRetryAttempts = 2;
const ollamaKeepAlive = "10m";

function sleep(milliseconds: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

export function isRetryableOllamaTransportError(error: unknown) {
  if (error instanceof TypeError) {
    return true;
  }

  if (error instanceof Error) {
    const normalizedMessage = error.message.toLowerCase();
    return normalizedMessage.includes("fetch failed") || normalizedMessage.includes("socket") || normalizedMessage.includes("econnreset");
  }

  return false;
}

export function formatOllamaFetchError(baseUrl: string, error: unknown, attempts: number) {
  const details = error instanceof Error ? error.message : String(error);
  return `Unable to reach Ollama at ${baseUrl} after ${attempts} attempt${attempts === 1 ? "" : "s"}. Make sure Ollama is running and OLLAMA_BASE_URL is correct. Underlying error: ${details}`;
}

export class OllamaProvider implements AiProvider {
  readonly name = "ollama";

  constructor(private readonly config: OllamaProviderConfig) {}

  async generateText(request: AiGenerateTextRequest): Promise<AiGenerateTextResponse> {
    const model = request.model ?? this.config.model;
    const endpoint = new URL("/api/chat", normalizeBaseUrl(this.config.baseUrl));
    const options: OllamaChatRequest["options"] = {
      num_ctx: this.config.numCtx,
    };

    if (typeof request.temperature === "number") {
      options.temperature = request.temperature;
    }

    if (typeof request.maxOutputTokens === "number") {
      options.num_predict = request.maxOutputTokens;
    }

    const payload: OllamaChatRequest = {
      model,
      messages: request.messages,
      stream: false,
      keep_alive: ollamaKeepAlive,
      ...(request.responseFormat === "json" ? { format: "json" } : {}),
      ...(Object.keys(options).length > 0 ? { options } : {}),
    };

    let response: Response | undefined;
    let lastTransportError: unknown;

    for (let attempt = 1; attempt <= ollamaTransportRetryAttempts; attempt += 1) {
      try {
        response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });
        lastTransportError = undefined;
        break;
      } catch (error) {
        lastTransportError = error;

        if (attempt >= ollamaTransportRetryAttempts || !isRetryableOllamaTransportError(error)) {
          throw new Error(formatOllamaFetchError(normalizeBaseUrl(this.config.baseUrl), error, attempt));
        }

        await sleep(ollamaTransportRetryDelayMs);
      }
    }

    if (!response) {
      throw new Error(formatOllamaFetchError(normalizeBaseUrl(this.config.baseUrl), lastTransportError, ollamaTransportRetryAttempts));
    }

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Ollama request failed (${response.status} ${response.statusText}): ${errorText.slice(0, 500)}`);
    }

    const responseJson = (await response.json()) as OllamaChatResponse;
    const rawOutputText = responseJson.message?.content?.trim() ?? "";

    if (!rawOutputText) {
      throw new Error("Ollama returned an empty response body");
    }

    return {
      provider: this.name,
      model: responseJson.model ?? model,
      rawOutputText,
      rawResponseJson: JSON.stringify(responseJson),
      finishReason: responseJson.done_reason ?? null,
    };
  }
}
