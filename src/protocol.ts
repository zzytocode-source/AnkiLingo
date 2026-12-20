export interface Sense {
  partOfSpeech: string;
  definition: string;
  attribution?: { source: string; license?: string; licenseUrl?: string };
}

export type LookupResult =
  | { status: "found"; senses: Sense[] }
  | { status: "consent_required" | "not_found" | "unavailable" };

export type LookupMessage = {
  type: "LOOKUP";
  requestId: string;
  word: string;
  grantConsent: boolean;
  usageSession?: string;
};

export type ExplainMessage = {
  type: "EXPLAIN";
  requestId: string;
  text: string;
  definition?: string;
  partOfSpeech?: string;
  previous?: string;
  provider?: ExplanationProvider;
  usageSession?: string;
  usageButton?: "initial" | "simpler";
};

export type TokenUsage = { input: number; output: number };
export type ExplanationProvider = "ollama" | "deepseek";

export type ExplainResult = ({ tokens?: TokenUsage } & (
  | { status: "ok"; text: string; model: string }
  | {
    status: "unavailable" | "access_denied" | "model_missing" | "selection_too_long"
      | "cannot_simplify" | "timed_out" | "incomplete" | "provider_changed"
      | "cloud_setup_required" | "cloud_key_invalid" | "cloud_balance" | "cloud_rate_limit" | "cloud_unavailable";
  }));

export type CancelMessage = { type: "CANCEL"; requestId: string };

export type OpenMessage = {
  type: "OPEN_CARD";
  menuSelection?: string;
  provider?: ExplanationProvider;
};

export type SelectionKind = "word" | "phrase" | "sentence" | "paragraph" | "paragraphs";

export type UsageMessage = {
  type: "USAGE";
  session: string;
} & (
  { event: "open"; kind: SelectionKind; label?: string; words: number }
  | { event: "active"; activeMs: number }
);

export function normalizeWord(selection: string): string | null {
  const word = selection
    .normalize("NFC")
    .replace(/[‘’]/gu, "'")
    .replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, "");
  if (word.length > 64 || !/^\p{Script=Latin}[\p{Script=Latin}\p{Mark}]*(?:['-]\p{Script=Latin}[\p{Script=Latin}\p{Mark}]*)*$/u.test(word)) {
    return null;
  }
  return word.toLowerCase();
}
