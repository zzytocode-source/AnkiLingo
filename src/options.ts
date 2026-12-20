import { readCloudSettings, saveCloudSettings, validCloudToken } from "./cloud-settings";

declare const __ANKILINGO_PERSONAL__: boolean;
declare const __ANKILINGO_BETA__: boolean;

const form = document.querySelector<HTMLFormElement>("form")!;
const tokenField = document.querySelector<HTMLInputElement>("#token")!;
const consentField = document.querySelector<HTMLInputElement>("#consent")!;
const save = document.querySelector<HTMLButtonElement>("#save")!;
const remove = document.querySelector<HTMLButtonElement>("#remove")!;
const feedback = document.querySelector<HTMLElement>("#feedback")!;
let storedToken = "";

if (__ANKILINGO_PERSONAL__) {
  document.title = "AnkiLingo Personal settings";
  document.querySelector("h1")!.textContent = "AnkiLingo Personal";
  document.querySelector('label[for="token"]')!.textContent = "DeepSeek API key";
  tokenField.setAttribute("aria-describedby", "key-lifetime");
  const lifetime = document.createElement("p");
  lifetime.id = "key-lifetime";
  lifetime.textContent = "Chrome clears the API key when it restarts. Enter it again to resume explanations.";
  tokenField.after(lifetime);
  document.querySelector(".consent span")!.textContent = "Enable cloud explanations. When I ask for an explanation, send the selection and any dictionary definition or previous explanation directly to DeepSeek using my own API key.";
  document.querySelector('a[href="privacy.html"]')!.textContent = "Privacy policy";
  tokenField.maxLength = 256;
  remove.textContent = "Remove API key";
} else if (!__ANKILINGO_BETA__) {
  document.title = "AnkiLingo settings";
  document.querySelector("h1")!.textContent = "AnkiLingo";
  document.querySelector('label[for="token"]')!.textContent = "AnkiLingo access token";
  document.querySelector('a[href="privacy.html"]')!.textContent = "Privacy policy";
}

function showSettings(token: string, consent: boolean) {
  storedToken = token;
  tokenField.value = "";
  tokenField.placeholder = __ANKILINGO_PERSONAL__
    ? token ? "API key saved" : "Paste your DeepSeek API key"
    : token ? "Token saved" : __ANKILINGO_BETA__ ? "Paste your beta token" : "Paste your AnkiLingo access token";
  consentField.checked = consent;
  remove.disabled = !token && !consent;
}

void readCloudSettings().then(({ token, consent }) => {
  showSettings(token, consent);
  save.disabled = false;
}).catch(() => { feedback.textContent = "Could not load settings. Reopen this page to try again."; });

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const token = tokenField.value.trim() || storedToken;
  const consent = consentField.checked;
  if ((token || consent) && !validCloudToken(token)) {
    feedback.textContent = __ANKILINGO_PERSONAL__ ? "Enter your DeepSeek API key."
      : __ANKILINGO_BETA__ ? "Enter the beta token you received from the developer." : "Enter your AnkiLingo access token.";
    tokenField.focus();
    return;
  }
  save.disabled = true;
  remove.disabled = true;
  try {
    await saveCloudSettings(token, consent);
    showSettings(token, consent);
    feedback.textContent = consent ? "Cloud explanations enabled." : "Cloud explanations turned off.";
  } catch {
    feedback.textContent = "Could not save your settings. Try again.";
    remove.disabled = !storedToken;
  } finally {
    save.disabled = false;
  }
});

remove.addEventListener("click", async () => {
  save.disabled = true;
  remove.disabled = true;
  try {
    await saveCloudSettings("", false);
    showSettings("", false);
    feedback.textContent = __ANKILINGO_PERSONAL__ ? "API key removed. Cloud explanations turned off." : "Token removed. Cloud explanations turned off.";
  } catch {
    feedback.textContent = __ANKILINGO_PERSONAL__ ? "Could not remove the API key. Try again." : "Could not remove the token. Try again.";
    remove.disabled = false;
  } finally {
    save.disabled = false;
  }
});
