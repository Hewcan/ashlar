import { Copy } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { t } from '../lib/i18n.ts';
import { Button, Dialog, Input } from './ui.tsx';

/** A secret the server only returns once. */
export function SecretDialog({
  title,
  label,
  secret,
  onClose,
  children,
}: {
  title: string;
  label: string;
  secret: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog title={title} onClose={onClose}>
      {children}
      <Input
        readOnly
        value={secret}
        aria-label={label}
        onFocus={(event) => event.target.select()}
      />
      <Button
        variant="primary"
        onClick={() => void navigator.clipboard?.writeText(secret).then(() => setCopied(true))}
      >
        <Copy size={16} aria-hidden /> {copied ? t.common.copied : t.common.copy}
      </Button>
    </Dialog>
  );
}
