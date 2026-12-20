import { lookupDictionary } from "./dictionary";
import { explainSelection } from "./ollama";
import { explainSelection as explainCloud } from "./cloud-explain";
import { normalizeWord } from "./protocol";
import type { ExplainMessage, LookupMessage, LookupResult, OpenMessage, UsageMessage } from "./protocol";
import { activeProvider, recordUsage, validSession } from "./usage";

declare const __ANKILINGO_CLOUD__: boolean;

const menuId = "explain-selected-word";
const consentKey = "dictionaryLookupAllowed";
const activeRequests = new Map<number, { requestId: string; controller: AbortController }>();
const openingCards = new Map<number, symbol>();

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.remove(menuId, () => {
    void chrome.runtime.lastError;
    chrome.contextMenus.create({
      id: menuId,
      title: "Explain selection",
      contexts: ["selection"],
      documentUrlPatterns: ["http://*/*", "https://*/*"],
    });
  });
});

chrome.action.onClicked.addListener((tab) => {
  void openCard(tab.id);
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== menuId || info.editable || (info.frameId ?? 0) !== 0) return;
  void openCard(tab?.id, info.selectionText);
});

async function openCard(tabId: number | undefined, menuSelection?: string) {
  if (tabId === undefined) return;
  const opening = Symbol();
  openingCards.set(tabId, opening);
  try {
    const [, provider] = await Promise.all([
      chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] }),
      __ANKILINGO_CLOUD__ ? "deepseek" as const : activeProvider(),
    ]);
    if (openingCards.get(tabId) !== opening) return;
    const message: OpenMessage = { type: "OPEN_CARD", menuSelection, provider };
    await chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
    if (openingCards.get(tabId) === opening) await setActionStatus(tabId, false);
  } catch {
    if (openingCards.get(tabId) === opening) await setActionStatus(tabId, true);
  } finally {
    if (openingCards.get(tabId) === opening) openingCards.delete(tabId);
  }
}

async function setActionStatus(tabId: number, unavailable: boolean) {
  await Promise.allSettled([
    chrome.action.setBadgeText({ tabId, text: unavailable ? "!" : "" }),
    chrome.action.setTitle({
      tabId,
      title: unavailable ? "AnkiLingo needs access to an ordinary web page" : "Explain the selection",
    }),
  ]);
}

chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  const tabId = sender.tab?.id;
  if (sender.id !== chrome.runtime.id || (sender.frameId ?? 0) !== 0 || tabId === undefined) return;
  if (!message || typeof message !== "object" || !("type" in message)) return;
  const page = sender.url ?? sender.tab?.url;

  if (__ANKILINGO_CLOUD__ && message.type === "OPEN_OPTIONS") {
    void chrome.runtime.openOptionsPage().then(() => reply(true), () => reply(false));
    return true;
  }
  if (!__ANKILINGO_CLOUD__ && isUsage(message)) {
    const fields = message.event === "open"
      ? { kind: message.kind, label: message.label, words: message.words }
      : { activeMs: message.activeMs };
    void recordUsage(message.session, message.event, fields, page).then(() => reply(true));
    return true;
  }
  if (message.type === "CANCEL" && "requestId" in message) {
    const current = activeRequests.get(tabId);
    if (current && current.requestId === message.requestId) current.controller.abort();
    return;
  }
  if (isLookup(message)) {
    void handleRequest(tabId, message.requestId, 4000, (signal) => lookup(message, signal, page))
      .then(reply, () => reply({ status: "unavailable" }));
    return true;
  }
  if (isExplain(message)) {
    if (!__ANKILINGO_CLOUD__) {
      const button = message.usageButton === "simpler" ? "simpler" : "initial";
      void recordUsage(message.usageSession, "model_click", { requestId: message.requestId, button }, page);
    }
    const explain = __ANKILINGO_CLOUD__ ? explainCloud : explainSelection;
    void handleRequest(tabId, message.requestId, 25_000, (signal) => explain(message, signal))
      .then((result) => {
        if (!__ANKILINGO_CLOUD__) {
          void recordUsage(message.usageSession, "model_result", {
            requestId: message.requestId,
            status: result.status,
            tokens: result.tokens,
            provider: message.provider ?? "ollama",
          }, page);
        }
        reply(result);
      }, () => reply({ status: "unavailable" }));
    return true;
  }
});

function isUsage(message: object): message is UsageMessage {
  const request = message as Partial<UsageMessage>;
  if (request.type !== "USAGE" || !validSession(request.session)) return false;
  if (request.event === "open") {
    return typeof request.words === "number" && Number.isSafeInteger(request.words) && request.words >= 1
      && ["word", "phrase", "sentence", "paragraph", "paragraphs"].includes(request.kind ?? "")
      && (request.label === undefined || (typeof request.label === "string" && request.label.length <= 100));
  }
  return request.event === "active" && typeof request.activeMs === "number"
    && Number.isSafeInteger(request.activeMs) && request.activeMs >= 0;
}

function isLookup(message: object): message is LookupMessage {
  return "type" in message && message.type === "LOOKUP"
    && "requestId" in message && typeof message.requestId === "string" && message.requestId.length <= 64
    && "word" in message && typeof message.word === "string" && message.word.length <= 64
    && "grantConsent" in message && typeof message.grantConsent === "boolean";
}

function isExplain(message: object): message is ExplainMessage {
  const request = message as Partial<ExplainMessage>;
  return request.type === "EXPLAIN"
    && typeof request.requestId === "string" && request.requestId.length <= 64
    && typeof request.text === "string"
    && (request.provider === undefined || request.provider === "ollama" || request.provider === "deepseek")
    && [request.definition, request.partOfSpeech, request.previous].every(
      (value) => value === undefined || typeof value === "string",
    );
}

async function handleRequest<Result>(
  tabId: number,
  requestId: string,
  timeout: number,
  run: (signal: AbortSignal) => Promise<Result>,
): Promise<Result> {
  const controller = new AbortController();
  activeRequests.get(tabId)?.controller.abort();
  activeRequests.set(tabId, { requestId, controller });
  const deadline = setTimeout(() => controller.abort(), timeout);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(deadline);
    if (activeRequests.get(tabId)?.controller === controller) activeRequests.delete(tabId);
  }
}

async function lookup(message: LookupMessage, signal: AbortSignal, page?: string): Promise<LookupResult> {
  const word = normalizeWord(message.word);
  if (!word) return { status: "not_found" };
  if (message.grantConsent) {
    await chrome.storage.local.set({ [consentKey]: true });
  } else {
    const settings = await chrome.storage.local.get(consentKey);
    if (settings[consentKey] !== true) return { status: "consent_required" };
  }
  const result = await lookupDictionary(word, signal);
  if (!__ANKILINGO_CLOUD__) {
    void recordUsage(message.usageSession, "dictionary", { requestId: message.requestId, status: result.status }, page);
  }
  return result;
}
