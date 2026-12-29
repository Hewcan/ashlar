import type { Session } from '@ashlar/shared';
import { LANGUAGES } from '@ashlar/shared/i18n';
import type { Language } from '@ashlar/shared/i18n';
import { useMutation } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api.ts';
import { language, setLanguage, t } from '../../lib/i18n.ts';
import { ErrorText, Field, Select } from '../ui.tsx';

// Changing the language mounts the page again: the keyboard must stay on the selector.
let refocus = false;
function restoreFocus(node: HTMLSelectElement | null) {
  if (!node || !refocus) return;
  refocus = false;
  node.focus();
}

export function LanguageSettings() {
  const change = useMutation({
    // Serialized, so that the last choice is the one that stays.
    scope: { id: 'language' },
    mutationFn: async (next: Language) => {
      const body: Pick<Session, 'language'> = { language: next };
      await api('/auth/language', 'PUT', body);
      refocus = true;
      await setLanguage(next);
    },
  });

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium">{t.language.title}</h2>
      <Field label={t.language.label}>
        <Select
          ref={restoreFocus}
          className="sm:!w-56"
          value={change.isPending ? change.variables : language}
          onChange={(event) => change.mutate(event.target.value as Language)}
        >
          {Object.entries(LANGUAGES).map(([code, { name }]) => (
            <option key={code} value={code} lang={code}>
              {name}
            </option>
          ))}
        </Select>
      </Field>
      <ErrorText>{change.error && errorMessage(change.error)}</ErrorText>
    </section>
  );
}
