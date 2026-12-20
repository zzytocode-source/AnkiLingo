import type { ExplanationProvider } from "./protocol";

declare const __ANKILINGO_USAGE_KEY__: string;
declare const __ANKILINGO_USAGE_BROWSER__: string;

const address = "http://127.0.0.1:11435";
export const usageEnabled = Boolean(__ANKILINGO_USAGE_KEY__);
export const localModelEndpoint = usageEnabled ? `${address}/chat` : "http://127.0.0.1:11434/api/chat";
export const localUsageHeaders: Record<string, string> = usageEnabled
  ? { "X-AnkiLingo-Key": __ANKILINGO_USAGE_KEY__ }
  : {};

export async function activeProvider(): Promise<ExplanationProvider> {
  if (!usageEnabled) return "ollama";
  try {
    const response = await fetch(`${address}/mode`, {
      method: "POST",
      headers: localUsageHeaders,
      credentials: "omit",
      referrerPolicy: "origin",
      redirect: "error",
      signal: AbortSignal.timeout(600),
    });
    if (response.ok && (await response.json()).provider === "deepseek") return "deepseek";
  } catch {
    // The local provider remains available when the bridge is offline.
  }
  return "ollama";
}

export function validSession(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{24}$/u.test(value);
}

function pageAddress(raw: string | undefined) {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol === "http:" || url.protocol === "https:") return `${url.origin}${url.pathname}`.slice(0, 2048);
  } catch {
    return undefined;
  }
  return undefined;
}

export async function recordUsage(session: unknown, event: string, fields: Record<string, unknown> = {}, url?: string) {
  if (!usageEnabled || !validSession(session)) return;
  try {
    await fetch(`${address}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...localUsageHeaders },
      credentials: "omit",
      referrerPolicy: "origin",
      redirect: "error",
      signal: AbortSignal.timeout(1500),
      body: JSON.stringify({ session, event, browser: __ANKILINGO_USAGE_BROWSER__, page: pageAddress(url), ...fields }),
    });
  } catch {
    // Usage recording should never interrupt reading.
  }
}
