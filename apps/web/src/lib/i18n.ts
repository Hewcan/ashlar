import { DEFAULT_LANGUAGE, DEFAULT_MESSAGES, LANGUAGES } from '@ashlar/shared/i18n';
import type { Language, Messages } from '@ashlar/shared/i18n';
import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'ashlar-language';

// Live bindings: read them while rendering, never in module constants. The whole interface is
// mounted again when they change (see main.tsx), so components do not have to subscribe.
export let language: Language = DEFAULT_LANGUAGE;
export let t: Messages = DEFAULT_MESSAGES;

const listeners = new Set<() => void>();
let requested: Language = language;

export async function setLanguage(next: Language): Promise<void> {
  requested = next;
  const messages = await LANGUAGES[next].load();
  // Another language was chosen while this one was loading.
  if (requested !== next) return;
  language = next;
  t = messages;
  document.documentElement.lang = next;
  try {
    // For the login page and the offline page, which cannot ask the server.
    localStorage.setItem(STORAGE_KEY, next);
    localStorage.setItem('ashlar-offline', JSON.stringify({ lang: next, ...messages.offline }));
  } catch {
    // Storage can be blocked: the server still remembers the choice.
  }
  for (const listener of listeners) listener();
}

/** Last language used on this device. Without it, the default one stays. */
export async function restoreLanguage(): Promise<void> {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && Object.hasOwn(LANGUAGES, saved)) await setLanguage(saved as Language);
  } catch {
    // Neither blocked storage nor a failed download may keep the app from starting.
  }
}

export function useLanguage(): Language {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => language,
  );
}
