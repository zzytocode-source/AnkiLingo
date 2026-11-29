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
};

export type ExplainMessage = {
  type: "EXPLAIN";
  requestId: string;
  text: string;
  definition?: string;
  partOfSpeech?: string;
  previous?: string;
};

export type ExplainResult =
  | { status: "ok"; text: string; model: string }
  | {
    status: "unavailable" | "access_denied" | "model_missing" | "selection_too_long"
      | "cannot_simplify" | "timed_out" | "incomplete";
  };

export type CancelMessage = { type: "CANCEL"; requestId: string };

export type OpenMessage = {
  type: "OPEN_CARD";
  menuSelection?: string;
};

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
