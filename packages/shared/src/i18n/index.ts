import { en } from './en.ts';
import type { Messages } from './en.ts';

export type { Messages };

interface Entry {
  /** In the language itself. */
  name: string;
  load: () => Promise<Messages>;
}

/**
 * To add a language, write its file and register it here. The key is a BCP 47 tag: it also
 * formats the dates and goes in the `lang` attribute.
 */
export const LANGUAGES = {
  en: { name: 'English', load: async () => en },
  es: { name: 'Español', load: async () => (await import('./es.ts')).es },
  fr: { name: 'Français', load: async () => (await import('./fr.ts')).fr },
  it: { name: 'Italiano', load: async () => (await import('./it.ts')).it },
  pt: { name: 'Português', load: async () => (await import('./pt.ts')).pt },
  de: { name: 'Deutsch', load: async () => (await import('./de.ts')).de },
} satisfies Record<string, Entry>;

export type Language = keyof typeof LANGUAGES;
export const LANGUAGE_CODES = Object.keys(LANGUAGES) as Language[];

/** Used until the user chooses, and while the chosen one loads. */
export const DEFAULT_LANGUAGE: Language = 'en';
export const DEFAULT_MESSAGES = en;
