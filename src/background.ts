import { lookupDictionary } from "./dictionary";
import { explainSelection } from "./ollama";
import { normalizeWord } from "./protocol";
import type { ExplainMessage, LookupMessage, LookupResult, OpenMessage } from "./protocol";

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
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
    if (openingCards.get(tabId) !== opening) return;
    const message: OpenMessage = { type: "OPEN_CARD", menuSelection };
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

  if (message.type === "CANCEL" && "requestId" in message) {
    const current = activeRequests.get(tabId);
    if (current && current.requestId === message.requestId) current.controller.abort();
    return;
  }
  if (isLookup(message)) {
    void handleRequest(tabId, message.requestId, 4000, (signal) => lookup(message, signal))
      .then(reply, () => reply({ status: "unavailable" }));
    return true;
  }
  if (isExplain(message)) {
    void handleRequest(tabId, message.requestId, 25_000, (signal) => explainSelection(message, signal))
      .then(reply, () => reply({ status: "unavailable" }));
    return true;
  }
});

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

async function lookup(message: LookupMessage, signal: AbortSignal): Promise<LookupResult> {
  const word = normalizeWord(message.word);
  if (!word) return { status: "not_found" };
  if (message.grantConsent) {
    await chrome.storage.local.set({ [consentKey]: true });
  } else {
    const settings = await chrome.storage.local.get(consentKey);
    if (settings[consentKey] !== true) return { status: "consent_required" };
  }
  return lookupDictionary(word, signal);
}
