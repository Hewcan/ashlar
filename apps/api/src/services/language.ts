import { languageSchema } from '@ashlar/shared';
import { DEFAULT_LANGUAGE, type Language, LANGUAGES, type Messages } from '@ashlar/shared/i18n';
import { eq } from 'drizzle-orm';
import type { Executor } from '../db/client.ts';
import { settings } from '../db/schema.ts';

const KEY = 'language';

export async function getLanguage(db: Executor): Promise<Language> {
  const [row] = await db.select().from(settings).where(eq(settings.key, KEY));
  const stored = languageSchema.shape.language.safeParse(row?.value);
  return stored.success ? stored.data : DEFAULT_LANGUAGE;
}

export async function saveLanguage(db: Executor, value: Language): Promise<void> {
  await db
    .insert(settings)
    .values({ key: KEY, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}

/** Texts in the language of the user, for what the server writes to them. */
export async function getMessages(db: Executor): Promise<Messages> {
  return LANGUAGES[await getLanguage(db)].load();
}
