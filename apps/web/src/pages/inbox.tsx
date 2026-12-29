import { GlobalTasks } from '../components/list/global-tasks.tsx';
import { t } from '../lib/i18n.ts';

const CATEGORIES = ['review', 'blocked'] as const;

export function InboxPage() {
  return (
    <main className="space-y-6 p-3 sm:p-4">
      <h1 className="text-xl font-medium">{t.shell.inbox}</h1>
      {CATEGORIES.map((category) => (
        <section key={category} aria-labelledby={category} className="space-y-2">
          <h2 id={category} className="text-lg font-medium">
            {t.categories[category]}
          </h2>
          <GlobalTasks filter={{ category }} />
        </section>
      ))}
    </main>
  );
}
