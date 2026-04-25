export type AiMessageRole = "system" | "user" | "assistant";

export type AiMessage = {
  role: AiMessageRole;
  content: string;
};

export type AiResponseFormat = "text" | "json";

export type AiGenerateTextRequest = {
  messages: AiMessage[];
  model?: string;
  responseFormat?: AiResponseFormat;
  temperature?: number;
  maxOutputTokens?: number;
};

export type AiGenerateTextResponse = {
  provider: string;
  model: string;
  rawOutputText: string;
  rawResponseJson: string | null;
  finishReason: string | null;
};

export interface AiProvider {
  readonly name: string;
  generateText(request: AiGenerateTextRequest): Promise<AiGenerateTextResponse>;
}
