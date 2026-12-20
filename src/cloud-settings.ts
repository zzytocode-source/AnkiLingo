declare const __ANKILINGO_PERSONAL__: boolean;

const settingsKey = __ANKILINGO_PERSONAL__ ? "ankilingoDeepSeekAccess" : "ankilingoBetaAccess";
const storage = __ANKILINGO_PERSONAL__ ? chrome.storage.session : chrome.storage.local;

export function validCloudToken(token: unknown): token is string {
  return typeof token === "string" && (__ANKILINGO_PERSONAL__
    ? /^sk-[A-Za-z0-9_-]{13,253}$/u.test(token)
    : /^[A-Za-z0-9_-]{43}$/u.test(token));
}

export async function readCloudSettings(): Promise<{ token: string; consent: boolean }> {
  const stored = (await storage.get(settingsKey))[settingsKey];
  const value = stored && typeof stored === "object" ? stored as { token?: unknown; consent?: unknown } : {};
  return {
    token: validCloudToken(value.token) ? value.token : "",
    consent: value.consent === true,
  };
}

export async function saveCloudSettings(token: string, consent: boolean) {
  await storage.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
  if (!token && !consent) {
    await storage.remove(settingsKey);
    return;
  }
  await storage.set({ [settingsKey]: { token, consent } });
}
