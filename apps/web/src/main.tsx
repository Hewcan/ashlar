import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { restoreLanguage, useLanguage } from './lib/i18n.ts';
import { queryClient, router } from './router.tsx';
import './styles.css';

/** The key mounts everything again when the language changes, so that every text is read again. */
function App() {
  return <RouterProvider key={useLanguage()} router={router} />;
}

await restoreLanguage();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);

// Only in production: in development it would get in the way of hot reloading.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const register = () => {
    // The app works without it (no offline page or notifications).
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  };
  // Loading the language may take longer than the page.
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register);
}
