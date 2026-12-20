import { readCloudSettings } from "./cloud-settings";
import { explanationInput, explanationResult } from "./explanation";
import type { ExplainMessage, ExplainResult } from "./protocol";

declare const __ANKILINGO_CLOUD_ORIGIN__: string;
declare const __ANKILINGO_PERSONAL__: boolean;

const model = "deepseek-flash";

export async function explainSelection(request: ExplainMessage, signal: AbortSignal): Promise<ExplainResult> {
  const { text, tooLong, maxTokens, messages } = explanationInput(request);
  if (tooLong) return { status: "selection_too_long" };
  if (!text) return { status: "cannot_simplify" };

  try {
    const { token, consent } = await readCloudSettings();
    if (!token || !consent) return { status: "cloud_setup_required" };
    const path = __ANKILINGO_PERSONAL__ ? "/chat/completions" : "/v1/chat/completions";
    const response = await fetch(`${__ANKILINGO_CLOUD_ORIGIN__}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messages, max_tokens: maxTokens, stream: false,
        ...(__ANKILINGO_PERSONAL__ ? { model, thinking: { type: "disabled" } } : {}),
      }),
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      signal,
    });
    if (response.status === 401) return { status: "cloud_key_invalid" };
    if (response.status === 402) return { status: "cloud_balance" };
    if (response.status === 429) return { status: "cloud_rate_limit" };
    if (!response.ok) return { status: "cloud_unavailable" };
    const result = await response.json() as {
      model?: string;
      choices?: { finish_reason?: string; message?: { content?: unknown } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const choice = result.choices?.[0];
    return explanationResult(request, choice?.message?.content, result.model ?? model,
      choice?.finish_reason === "length", result.usage?.prompt_tokens, result.usage?.completion_tokens);
  } catch {
    return { status: signal.aborted ? "timed_out" : "cloud_unavailable" };
  }
}
