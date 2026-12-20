import type { ExplainMessage, ExplainResult } from "./protocol";
import { localModelEndpoint, localUsageHeaders, usageEnabled } from "./usage";
import { explanationInput, explanationResult } from "./explanation";

const model = "qwen3:4b-instruct";
export async function explainSelection(request: ExplainMessage, signal: AbortSignal): Promise<ExplainResult> {
  const { text, tooLong, maxTokens, messages } = explanationInput(request);
  if (tooLong) return { status: "selection_too_long" };
  if (!text) return { status: "cannot_simplify" };
  const cloud = request.provider === "deepseek";
  if (cloud && !usageEnabled) return { status: "cloud_unavailable" };

  try {
    const response = await fetch(localModelEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...localUsageHeaders },
      credentials: "omit",
      // Safari needs the extension origin on the local POST for Ollama's allowlist.
      referrerPolicy: "origin",
      redirect: "error",
      signal,
      body: JSON.stringify({
        model,
        provider: cloud ? "deepseek" : undefined,
        stream: false,
        think: false,
        keep_alive: "2m",
        options: {
          num_ctx: 8192,
          num_predict: maxTokens,
          temperature: 0.2,
        },
        messages,
      }),
    });
    if (cloud) {
      if (response.status === 409) return { status: "provider_changed" };
      if (response.status === 401) return { status: "cloud_key_invalid" };
      if (response.status === 402) return { status: "cloud_balance" };
      if (response.status === 429) return { status: "cloud_rate_limit" };
      if (!response.ok) return { status: "cloud_unavailable" };
    }
    if (response.status === 403) return { status: "access_denied" };
    if (response.status === 404) return { status: "model_missing" };
    if (!response.ok) return { status: "unavailable" };
    const payload = await response.json() as {
      model?: unknown;
      done_reason?: unknown;
      message?: { content?: unknown };
      prompt_eval_count?: number;
      eval_count?: number;
    };
    return explanationResult(request, payload.message?.content, typeof payload.model === "string" ? payload.model : model,
      payload.done_reason === "length", payload.prompt_eval_count, payload.eval_count);
  } catch {
    if (signal.aborted) return { status: "timed_out" };
    return { status: cloud ? "cloud_unavailable" : "unavailable" };
  }
}
