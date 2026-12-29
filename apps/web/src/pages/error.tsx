import { Link } from '@tanstack/react-router';
import { Button, ErrorText } from '../components/ui.tsx';
import { errorMessage } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';

const pageClass = 'mx-auto max-w-lg space-y-4 px-4 py-16 text-center';

export function NotFoundPage() {
  return (
    <main className={pageClass}>
      <h1 className="text-xl font-medium">{t.errorPages.notFound}</h1>
      <p className="text-muted">{t.errorPages.notFoundText}</p>
      <Link to="/" className="inline-flex min-h-9 items-center text-accent-text underline">
        {t.errorPages.home}
      </Link>
    </main>
  );
}

export function ErrorPage({ error }: { error: unknown }) {
  return (
    <main className={pageClass}>
      <h1 className="text-xl font-medium">{t.errorPages.error}</h1>
      <ErrorText>{errorMessage(error)}</ErrorText>
      <Button onClick={() => window.location.reload()}>{t.errorPages.reload}</Button>
    </main>
  );
}
