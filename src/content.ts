import styles from "./card.css";
import { normalizeWord } from "./protocol";
import type { CancelMessage, ExplainMessage, ExplainResult, LookupMessage, LookupResult, OpenMessage, Sense } from "./protocol";

const explanationErrors: Record<Exclude<ExplainResult["status"], "ok">, string> = {
  unavailable: "Could not reach the local model. Check that Ollama is running on this Mac.",
  access_denied: "Ollama blocked this extension. Add this extension’s origin to OLLAMA_ORIGINS and restart Ollama.",
  model_missing: "The local model is missing. In a terminal, run ollama pull qwen3:4b-instruct.",
  selection_too_long: "This selection is too long for the local model. Try a shorter section.",
  cannot_simplify: "The local model did not return a simpler version. You can try again.",
  timed_out: "The local model took too long. Wait a moment and try again.",
  incomplete: "The local model reached its response limit. Try a shorter section.",
};

const frame = globalThis as typeof globalThis & { ankiLingoContentLoaded?: boolean };
let closeCard: ((restoreFocus: boolean) => void) | undefined;
let requestSequence = 0;

if (!frame.ankiLingoContentLoaded) {
  frame.ankiLingoContentLoaded = true;
  chrome.runtime.onMessage.addListener((message: OpenMessage, sender, reply) => {
    if (sender.id !== chrome.runtime.id || message?.type !== "OPEN_CARD") return;
    if (message.menuSelection !== undefined && typeof message.menuSelection !== "string") return;
    showSelection(message.menuSelection);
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

function showSelection(menuSelection?: string) {
  const { text, range } = selectionOnPage(menuSelection);
  const word = normalizeWord(text);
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
    const simplify = button(sense ? "Explain more simply" : "Explain with local AI", "primary");
    const answer = element("div", "explanation");
    const title = element("span", "label", "Local AI");
    const answerText = element("p", "definition-text");
    const message = status("");
    message.hidden = true;
    answer.setAttribute("aria-live", "polite");
    answer.append(title, answerText);
    answer.hidden = true;
    let previous: string | undefined;
    simplify.onclick = async () => {
      cancelActiveRequest();
      const requestId = startRequest();
      simplify.disabled = true;
      message.textContent = "Explaining on this Mac…";
      message.hidden = false;
      position();
      const request: ExplainMessage = {
        type: "EXPLAIN",
        requestId,
        text,
        definition: sense?.definition,
        partOfSpeech: sense?.partOfSpeech,
        previous,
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
        title.textContent = `Local AI · ${result.model}`;
        answerText.textContent = result.text;
        answer.hidden = false;
        message.hidden = true;
        simplify.textContent = "Explain more simply";
      } else {
        message.textContent = explanationErrors[result?.status ?? "unavailable"];
      }
      position();
    };
    controls.append(answer, message, simplify);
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
