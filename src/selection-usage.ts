import type { SelectionKind, UsageMessage } from "./protocol";

declare const __ANKILINGO_USAGE_ENABLED__: boolean;

function paragraph(node: Node) {
  const element = node instanceof Element ? node : node.parentElement;
  return element?.closest("p, li, blockquote, pre");
}

function compact(text: string) {
  return text.replace(/\s+/gu, " ").trim();
}

function selectionKind(text: string, words: number, range?: Range): SelectionKind {
  if (/\n\s*\n/u.test(text)) return "paragraphs";
  if (range) {
    const start = paragraph(range.startContainer);
    const end = paragraph(range.endContainer);
    if (start && end && start !== end) return "paragraphs";
    if (start && start === end && words >= 5 && compact(start.textContent ?? "") === compact(text)) return "paragraph";
  }
  if (words >= 35 || /[.!?][”’"']?\s+\p{Lu}/u.test(text)) return "paragraph";
  return words >= 12 || /[.!?][”’"']?$/u.test(text) ? "sentence" : "phrase";
}

export function startUsage(text: string, word: string | null, range: Range | undefined, signal: AbortSignal) {
  if (!__ANKILINGO_USAGE_ENABLED__ || !text) return undefined;
  const session = Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2, "0")).join("");
  const words = compact(text).split(" ").length;
  const kind = word ? "word" : selectionKind(text, words, range);
  const phrase = compact(text);
  const label = word ?? (kind === "phrase" && phrase.length <= 100 && !/[@/\\]/u.test(phrase) ? phrase : undefined);
  const send = (message: UsageMessage) => void chrome.runtime.sendMessage(message).catch(() => {});
  send({ type: "USAGE", event: "open", session, kind, label, words });

  let activeMs = 0;
  let activeSince: number | undefined;
  let lastSent = 0;
  function snapshot(force = false) {
    const now = performance.now();
    if (activeSince !== undefined) activeMs += now - activeSince;
    const visible = !force && document.visibilityState === "visible" && document.hasFocus();
    activeSince = visible ? now : undefined;
    if (Math.round(activeMs) > lastSent) {
      lastSent = Math.round(activeMs);
      send({ type: "USAGE", event: "active", session, activeMs: lastSent });
    }
  }
  function update() { snapshot(); }
  function close() { snapshot(true); }
  update();
  document.addEventListener("visibilitychange", update, { signal });
  window.addEventListener("focus", update, { signal });
  window.addEventListener("blur", update, { signal });
  window.addEventListener("pagehide", close, { signal });
  window.addEventListener("pageshow", update, { signal });
  const timer = window.setInterval(update, 10_000);
  signal.addEventListener("abort", () => {
    window.clearInterval(timer);
    close();
  }, { once: true });
  return session;
}
