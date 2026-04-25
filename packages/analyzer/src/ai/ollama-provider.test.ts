import test from "node:test";
import assert from "node:assert/strict";
import { OllamaProvider, formatOllamaFetchError, isRetryableOllamaTransportError } from "./ollama-provider.js";

test("formatOllamaFetchError includes the base URL and original error message", () => {
  const error = new TypeError("fetch failed");
  const message = formatOllamaFetchError("http://localhost:11434", error, 2);

  assert.match(message, /Unable to reach Ollama at http:\/\/localhost:11434/);
  assert.match(message, /after 2 attempts/);
  assert.match(message, /Make sure Ollama is running/);
  assert.match(message, /Underlying error: fetch failed/);
});

test("isRetryableOllamaTransportError detects transient fetch transport errors", () => {
  assert.equal(isRetryableOllamaTransportError(new TypeError("fetch failed")), true);
  assert.equal(isRetryableOllamaTransportError(new Error("socket hang up")), true);
  assert.equal(isRetryableOllamaTransportError(new Error("ECONNRESET while reading response")), true);
  assert.equal(isRetryableOllamaTransportError(new Error("bad request")), false);
});

test("OllamaProvider sends options.num_ctx on every request", async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody = "";

  globalThis.fetch = (async (_input, init) => {
    capturedBody = String(init?.body ?? "");

    return new Response(
      JSON.stringify({
        model: "llama3.2",
        message: {
          role: "assistant",
          content: '{"status":"ok"}',
        },
        done_reason: "stop",
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      },
    );
  }) as typeof fetch;

  try {
    const provider = new OllamaProvider({
      baseUrl: "http://localhost:11434",
      model: "llama3.2",
      numCtx: 8192,
    });

    await provider.generateText({
      messages: [{ role: "user", content: "ping" }],
      responseFormat: "json",
      temperature: 0,
      maxOutputTokens: 32,
    });

    const payload = JSON.parse(capturedBody) as {
      options?: {
        num_ctx?: number;
        num_predict?: number;
      };
    };

    assert.equal(payload.options?.num_ctx, 8192);
    assert.equal(payload.options?.num_predict, 32);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
