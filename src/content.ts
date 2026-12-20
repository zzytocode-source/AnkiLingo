import styles from "./card.css";
import { normalizeWord } from "./protocol";
import { startUsage } from "./selection-usage";
import type { CancelMessage, ExplainMessage, ExplainResult, ExplanationProvider, LookupMessage, LookupResult, OpenMessage, Sense } from "./protocol";

declare const __ANKILINGO_PERSONAL__: boolean;
declare const __ANKILINGO_CLOUD__: boolean;
declare const __ANKILINGO_BETA__: boolean;

const explanationErrors: Record<Exclude<ExplainResult["status"], "ok">, string> = {
  unavailable: __ANKILINGO_CLOUD__ ? "AnkiLingo is unavailable. Try again in a moment." : "Could not reach the local model. Check that Ollama is running on this Mac.",
  access_denied: __ANKILINGO_CLOUD__ ? "AnkiLingo denied access." : "Ollama blocked this extension. Add this extension’s origin to OLLAMA_ORIGINS and restart Ollama.",
  model_missing: __ANKILINGO_CLOUD__ ? "The explanation model is unavailable." : "The local model is missing. In a terminal, run ollama pull qwen3:4b-instruct.",
  selection_too_long: "This selection is too long. Try a shorter section.",
  cannot_simplify: "AnkiLingo did not return a simpler version. You can try again.",
  timed_out: "The explanation took too long. Wait a moment and try again.",
  incomplete: "The model reached its response limit. Try a shorter section.",
  provider_changed: "The model changed. Reopen this card to use the current setting.",
  cloud_setup_required: __ANKILINGO_PERSONAL__ ? "Enter your DeepSeek API key in AnkiLingo settings to enable cloud explanations for this Chrome session."
    : __ANKILINGO_BETA__ ? "Add your beta token and enable cloud explanations in AnkiLingo settings."
    : "Add your AnkiLingo access token and enable cloud explanations in AnkiLingo settings.",
  cloud_key_invalid: __ANKILINGO_PERSONAL__ ? "DeepSeek rejected your API key. Check it in AnkiLingo settings."
    : __ANKILINGO_CLOUD__ ? "Your AnkiLingo token was rejected. Check it in AnkiLingo settings."
    : "DeepSeek rejected the API key. Edit it with ankilingo env, then run ankilingo deepseek.",
  cloud_balance: "The DeepSeek API balance is too low. Check your account balance.",
  cloud_rate_limit: __ANKILINGO_CLOUD__ && !__ANKILINGO_PERSONAL__ ? "AnkiLingo reached its request limit. Try again later." : "DeepSeek is receiving too many requests. Wait a moment and try again.",
  cloud_unavailable: "DeepSeek is unavailable. Check your connection and try again.",
};

const frame = globalThis as typeof globalThis & { ankiLingoContentLoaded?: boolean };
let closeCard: ((restoreFocus: boolean) => void) | undefined;
let requestSequence = 0;

if (!frame.ankiLingoContentLoaded) {
  frame.ankiLingoContentLoaded = true;
  chrome.runtime.onMessage.addListener((message: OpenMessage, sender, reply) => {
    if (sender.id !== chrome.runtime.id || message?.type !== "OPEN_CARD") return;
    if (message.menuSelection !== undefined && typeof message.menuSelection !== "string") return;
    showSelection(message.menuSelection, message.provider === "deepseek" ? "deepseek" : "ollama");
    reply(true);
  });
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label: string, className: string) {
  const control = element("button", className, label);
  control.type = "button";
  return control;
}

function selectionOnPage(menuSelection?: string): { text: string; range?: Range } {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && (focused.isContentEditable || focused.matches("input, textarea"))) {
    return { text: "" };
  }
  const selection = window.getSelection();
  const pageText = selection?.toString().trim() ?? "";
  const text = menuSelection?.trim() || pageText;
  if (!text || !selection?.rangeCount) return { text };
  for (const node of [selection.anchorNode, selection.focusNode]) {
    const target = node instanceof HTMLElement ? node : node?.parentElement;
    if (target?.isContentEditable || target?.closest("input, textarea")) return { text: "" };
  }
  if (pageText.replace(/\s+/gu, " ") !== text.replace(/\s+/gu, " ")) return { text };
  return { text: pageText, range: selection.getRangeAt(0).cloneRange() };
}

function showSelection(menuSelection: string | undefined, provider: ExplanationProvider) {
  const { text, range } = selectionOnPage(menuSelection);
  const word = normalizeWord(text);
  const cloud = provider === "deepseek";
  closeCard?.(false);

  const previousFocus = document.activeElement;
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "closed" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(styles);
  root.adoptedStyleSheets = [sheet];

  const card = element("section", "card");
  const title = element("h2", "word", word ? text : text ? "Selected text" : "Explain text");
  title.id = "ankilingo-title";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-labelledby", title.id);
  card.tabIndex = -1;
  const dismissButton = button("×", "close");
  dismissButton.setAttribute("aria-label", "Close explanation");
  const header = element("header", "header");
  header.append(title, dismissButton);
  const body = element("div", "body");
  card.append(header, body);
  root.append(card);
  (document.body ?? document.documentElement).append(host);

  const events = new AbortController();
  const { signal } = events;
  const usageSession = __ANKILINGO_CLOUD__ ? undefined : startUsage(text, word, range, signal);
  let activeRequest: string | undefined;

  function position() {
    const padding = 12;
    const rect = range?.getBoundingClientRect();
    const maxLeft = Math.max(padding, window.innerWidth - host.offsetWidth - padding);
    const maxTop = Math.max(padding, window.innerHeight - host.offsetHeight - padding);
    let left = maxLeft;
    let top = padding;
    if (rect && rect.width > 0 && rect.bottom > 0 && rect.top < window.innerHeight) {
      left = Math.min(maxLeft, Math.max(padding, rect.left));
      const below = rect.bottom + 8;
      const above = rect.top - host.offsetHeight - 8;
      top = Math.min(maxTop, Math.max(padding, below <= maxTop || above < padding ? below : above));
    }
    host.style.left = `${left}px`;
    host.style.top = `${top}px`;
  }

  function dismiss(restoreFocus: boolean) {
    const focusInsideCard = document.activeElement === host;
    cancelActiveRequest();
    events.abort();
    host.remove();
    if (closeCard === dismiss) closeCard = undefined;
    if (restoreFocus && focusInsideCard && previousFocus instanceof HTMLElement && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true });
    }
  }

  function cancelActiveRequest() {
    if (!activeRequest) return;
    const message: CancelMessage = { type: "CANCEL", requestId: activeRequest };
    activeRequest = undefined;
    void chrome.runtime.sendMessage(message).catch(() => {});
  }

  function startRequest() {
    const requestId = `${Date.now()}-${++requestSequence}`;
    activeRequest = requestId;
    return requestId;
  }

  closeCard = dismiss;
  dismissButton.addEventListener("click", () => dismiss(true), { signal });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      dismiss(true);
    }
  }, { signal });
  document.addEventListener("pointerdown", (event) => {
    if (!event.composedPath().includes(host)) dismiss(false);
  }, { signal, capture: true });
  window.addEventListener("resize", position, { signal });
  window.addEventListener("scroll", position, { signal, capture: true, passive: true });

  function setBody(...nodes: HTMLElement[]) {
    const focusWillBeRemoved = body.contains(root.activeElement);
    body.replaceChildren(...nodes);
    position();
    if (focusWillBeRemoved) card.focus({ preventScroll: true });
  }

  function status(text: string) {
    const paragraph = element("p", "message", text);
    paragraph.setAttribute("role", "status");
    return paragraph;
  }

  async function findWord(selectedWord: string, grantConsent = false) {
    const requestId = startRequest();
    setBody(status("Looking up the word…"));
    const message: LookupMessage = {
      type: "LOOKUP",
      requestId,
      word: selectedWord,
      grantConsent,
      usageSession,
    };
    let result: LookupResult;
    try {
      result = await chrome.runtime.sendMessage(message) as LookupResult;
    } catch {
      result = { status: "unavailable" };
    }
    if (signal.aborted || activeRequest !== requestId) return;
    activeRequest = undefined;
    switch (result?.status) {
      case "found":
        showMeanings(result.senses);
        break;
      case "consent_required": {
        const allow = button("Look up word", "primary");
        allow.onclick = () => void findWord(selectedWord, true);
        setBody(status("AnkiLingo sends only the selected word to Free Dictionary API."), allow);
        break;
      }
      case "not_found":
        setBody(status("The dictionary has no entry for this word."), simplification());
        break;
      default: {
        const retry = button("Try again", "primary");
        retry.onclick = () => void findWord(selectedWord);
        setBody(status("The dictionary is unavailable right now."), retry, simplification());
      }
    }
  }

  function showMeanings(senses: Sense[]) {
    const definition = element("div", "definition");
    const controls = element("div", "controls");
    const meaning = element("label", "meaning");
    const select = element("select");
    meaning.append(element("span", "label", "Meaning"), select);

    senses.forEach((sense, index) => {
      const optionLabel = sense.partOfSpeech ? `${sense.partOfSpeech} · ${sense.definition}` : sense.definition;
      const option = element("option", undefined, optionLabel);
      option.value = String(index);
      select.append(option);
    });

    function selectMeaning(index: number) {
      cancelActiveRequest();
      const sense = senses[index];
      const part = element("p", "part", sense.partOfSpeech);
      const text = element("p", "definition-text", sense.definition);
      definition.replaceChildren(part, text, attribution(sense));
      if (!sense.partOfSpeech) part.hidden = true;

      controls.replaceChildren(simplification(sense));
      position();
    }

    select.addEventListener("change", () => selectMeaning(select.selectedIndex), { signal });
    setBody(...(senses.length > 1 ? [meaning] : []), definition, controls);
    selectMeaning(0);
  }

  function simplification(sense?: Sense) {
    const controls = element("div", "controls");
    const initialLabel = cloud
      ? sense ? "Explain more simply with DeepSeek" : "Explain with DeepSeek"
      : sense ? "Explain more simply" : "Explain with local AI";
    const simplify = button(initialLabel, "primary");
    const answer = element("div", "explanation");
    const providerLabel = cloud ? "DeepSeek" : "Local AI";
    const title = element("span", "label", providerLabel);
    const answerText = element("p", "definition-text");
    const message = status("");
    const settings = __ANKILINGO_CLOUD__ ? button("Open settings", "primary") : undefined;
    if (settings) {
      settings.hidden = true;
      settings.onclick = () => {
        void chrome.runtime.sendMessage({ type: "OPEN_OPTIONS" }).then((opened) => {
          if (!opened) message.textContent = "Right-click the AnkiLingo icon and choose Options.";
        }).catch(() => { message.textContent = "Right-click the AnkiLingo icon and choose Options."; });
      };
    }
    message.hidden = true;
    answer.setAttribute("aria-live", "polite");
    answer.append(title, answerText);
    answer.hidden = true;
    let previous: string | undefined;
    simplify.onclick = async () => {
      cancelActiveRequest();
      const requestId = startRequest();
      simplify.disabled = true;
      if (settings) settings.hidden = true;
      message.textContent = cloud ? "Asking DeepSeek…" : "Explaining on this Mac…";
      message.hidden = false;
      position();
      const request: ExplainMessage = {
        type: "EXPLAIN",
        requestId,
        text,
        definition: sense?.definition,
        partOfSpeech: sense?.partOfSpeech,
        previous,
        provider,
        usageSession,
        usageButton: sense || previous ? "simpler" : "initial",
      };
      let result: ExplainResult;
      try {
        result = await chrome.runtime.sendMessage(request) as ExplainResult;
      } catch {
        result = { status: "unavailable" };
      }
      if (signal.aborted || activeRequest !== requestId) return;
      activeRequest = undefined;
      simplify.disabled = false;
      if (result?.status === "ok") {
        previous = result.text;
        title.textContent = `${providerLabel} · ${result.model}`;
        answerText.textContent = result.text;
        answer.hidden = false;
        message.hidden = true;
        simplify.textContent = "Explain more simply";
      } else {
        const code = result?.status ?? (cloud ? "cloud_unavailable" : "unavailable");
        message.textContent = cloud && code === "incomplete" ? "DeepSeek reached the response limit. Try a shorter section." : explanationErrors[code];
        if (settings) settings.hidden = code !== "cloud_setup_required" && code !== "cloud_key_invalid";
      }
      position();
    };
    if (cloud) controls.append(element("p", "message", __ANKILINGO_CLOUD__ && !__ANKILINGO_PERSONAL__
      ? "AnkiLingo sends the selected text and any definition or previous explanation to DeepSeek through its server."
      : "This sends the selected text and any dictionary definition or previous explanation to DeepSeek."));
    controls.append(answer, message, simplify);
    if (settings) controls.append(settings);
    return controls;
  }

  if (word) void findWord(word);
  else if (text) {
    const excerpt = element("blockquote", "selection-text", text);
    excerpt.tabIndex = 0;
    excerpt.setAttribute("aria-label", "Original selection");
    setBody(excerpt, simplification());
  } else {
    setBody(status("Select a word or passage on the page, then open AnkiLingo again."));
  }
  card.focus({ preventScroll: true });
}

function attribution(sense: Sense) {
  const footer = element("p", "source");
  const source = sense.attribution;
  footer.append(sourceLink("Free Dictionary API", "https://dictionaryapi.dev/"));
  if (source) {
    footer.append(" · ", sourceLink("Wiktionary", source.source));
    if (source.license && source.licenseUrl) {
      footer.append(" · ", sourceLink(source.license, source.licenseUrl));
    } else if (source.license) {
      footer.append(` · ${source.license}`);
    }
  }
  return footer;
}

function sourceLink(label: string, url: string) {
  const link = element("a", undefined, label);
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}
