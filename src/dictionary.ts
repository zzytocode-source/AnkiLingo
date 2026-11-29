import type { LookupResult, Sense } from "./protocol";

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? value as Record<string, unknown>
    : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown, limit: number): string {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function sourceUrl(value: unknown, host: string): string | undefined {
  if (typeof value !== "string" || value.length > 1024) return;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && url.host === host && !url.username && !url.password) {
      return url.href;
    }
  } catch {
    // A malformed source link doesn't prevent displaying the definition.
  }
}

function extractSenses(payload: unknown): Sense[] {
  const senses: Sense[] = [];
  const seen = new Set<string>();
  for (const rawEntry of list(payload)) {
    const entry = record(rawEntry);
    const source = list(entry.sourceUrls)
      .map((url) => sourceUrl(url, "en.wiktionary.org"))
      .find(Boolean);
    const rawLicense = record(entry.license);
    const attribution = source
      ? {
          source,
          license: text(rawLicense.name, 60),
          licenseUrl: sourceUrl(rawLicense.url, "creativecommons.org"),
        }
      : undefined;

    for (const rawMeaning of list(entry.meanings)) {
      const meaning = record(rawMeaning);
      const partOfSpeech = text(meaning.partOfSpeech, 40);
      for (const rawDefinition of list(meaning.definitions)) {
        const definition = text(record(rawDefinition).definition, 1000);
        const key = `${partOfSpeech}\n${definition}`;
        if (!definition || seen.has(key)) continue;
        senses.push({ partOfSpeech, definition, attribution });
        seen.add(key);
        if (senses.length === 20) return senses;
      }
    }
  }
  return senses;
}

export async function lookupDictionary(word: string, signal: AbortSignal): Promise<LookupResult> {
  try {
    const response = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
      { signal, credentials: "omit", referrerPolicy: "no-referrer", redirect: "error" },
    );
    if (response.status === 404) return { status: "not_found" };
    if (!response.ok) return { status: "unavailable" };
    const senses = extractSenses(await response.json());
    return senses.length ? { status: "found", senses } : { status: "unavailable" };
  } catch {
    return { status: "unavailable" };
  }
}
