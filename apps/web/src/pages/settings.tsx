import { Agents } from '../components/settings/agents.tsx';
import { ApiKeys } from '../components/settings/api-keys.tsx';
import { AuditLog } from '../components/settings/audit-log.tsx';
import { LanguageSettings } from '../components/settings/language.tsx';
import { Notifications } from '../components/settings/notifications.tsx';
import { Password } from '../components/settings/password.tsx';
import { t } from '../lib/i18n.ts';

export function SettingsPage() {
  return (
    <main className="max-w-3xl space-y-10 p-4 sm:p-6">
      <h1 className="text-xl font-medium">{t.shell.settings}</h1>
      <LanguageSettings />
      <Notifications />
      <ApiKeys />
      <Agents />
      <Password />
      <AuditLog />
    </main>
  );
}
