import { X } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from 'react';
import { t } from '../lib/i18n.ts';

const VARIANTS = {
  primary: 'bg-accent text-on-accent border-transparent hover:brightness-95 font-medium',
  secondary: 'bg-surface text-text border-border hover:bg-bg',
  ghost: 'bg-transparent text-muted border-transparent hover:text-text hover:bg-border/40',
  danger: 'bg-transparent text-danger border-danger/40 hover:bg-danger/10',
};

export function Button({
  variant = 'secondary',
  className = '',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANTS }) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border px-3 py-1.5 transition-colors disabled:opacity-50 ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}

// Touch screens: comfortable targets, and 16px text because iOS zooms in on anything smaller.
export const inputClass =
  'w-full min-h-9 rounded-lg border border-border bg-bg px-3 py-1.5 text-text placeholder:text-muted pointer-coarse:min-h-11 pointer-coarse:text-base';

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Input({ className = '', ...props }: ComponentProps<'input'>) {
  return <input className={`${inputClass} ${className}`} {...props} />;
}

export function ErrorText({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="text-danger">
      {children}
    </p>
  );
}

export function Logo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <img src="/favicon.svg" alt="" className="size-7" />
      <span className="text-xl font-medium tracking-tight">ashlar</span>
    </span>
  );
}

/** Native <select>: keyboard and forms come from the browser, the looks from styles.css. */
export function Select({ className = '', ...props }: ComponentProps<'select'>) {
  return <select className={`${inputClass} select pr-8 ${className}`} {...props} />;
}

export function Textarea({ className = '', ...props }: ComponentProps<'textarea'>) {
  return <textarea className={`${inputClass} ${className}`} {...props} />;
}

/** Modal on a native <dialog>: focus handling and Escape come from the browser. */
export function Dialog({
  title,
  onClose,
  className = 'w-full max-w-lg',
  children,
}: {
  title: ReactNode;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // Nested dialogs bubble these events through React, hence the target checks.
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
      onClose={(event) => {
        // StrictMode closes and reopens: only react when it stays closed.
        if (event.target === event.currentTarget && !event.currentTarget.open) onClose();
      }}
      className={`m-auto max-h-[90dvh] overflow-y-auto rounded-2xl border border-border bg-surface p-0 text-text backdrop:bg-black/45 max-sm:max-w-[calc(100vw-1rem)] ${className}`}
    >
      <div className="space-y-4 p-4 sm:p-6">
        <div className="flex items-start gap-2">
          <h2 id={titleId} className="mr-auto min-w-0 text-lg font-medium">
            {title}
          </h2>
          <Button variant="ghost" aria-label={t.common.close} onClick={onClose}>
            <X size={18} />
          </Button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function ConfirmDialog({
  title,
  confirmLabel,
  onConfirm,
  onClose,
  disabled,
  children,
}: {
  title: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Dialog title={title} onClose={onClose} className="w-full max-w-md">
      {children}
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>{t.common.cancel}</Button>
        <Button variant="danger" disabled={disabled} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
