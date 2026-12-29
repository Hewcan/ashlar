import { LANGUAGE_CODES } from '@ashlar/shared/i18n';
import { afterEach, expect, it } from 'vitest';
import { restoreLanguage, setLanguage, t } from '../src/lib/i18n.ts';
import { formatShortDate, weekdayName } from '../src/lib/text.ts';

afterEach(() => setLanguage('en'));

it('changes texts, dates and the document, and remembers the choice', async () => {
  expect(t.common.save).toBe('Save');
  await setLanguage('de');
  expect(t.common.save).toBe('Speichern');
  expect(weekdayName(1)).toBe('Montag');
  expect(formatShortDate('2020-05-15T12:00:00Z')).toBe('15. Mai 2020');
  expect(document.documentElement.lang).toBe('de');
  expect(localStorage.getItem('ashlar-language')).toBe('de');
  expect(JSON.parse(localStorage.getItem('ashlar-offline')!)).toMatchObject({ lang: 'de' });
});

it('restores the last language and ignores an unknown one', async () => {
  localStorage.setItem('ashlar-language', 'fr');
  await restoreLanguage();
  expect(weekdayName(7)).toBe('Dimanche');
  localStorage.setItem('ashlar-language', 'toString');
  await restoreLanguage();
  expect(document.documentElement.lang).toBe('fr');
});

it('keeps the last choice when an earlier one finishes loading later', async () => {
  await Promise.all([setLanguage('it'), setLanguage('en')]);
  expect(document.documentElement.lang).toBe('en');
});

it.each(LANGUAGE_CODES)('has dates in %s', (code) => {
  expect(Intl.DateTimeFormat.supportedLocalesOf(code)).toEqual([code]);
});
