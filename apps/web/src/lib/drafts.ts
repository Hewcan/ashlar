import { useSyncExternalStore } from 'react';

// Outside the components, so that closing the task or changing tab does not lose the text.
// shortcut: in memory only, move to sessionStorage if drafts must survive a page reload.
const store = new Map<string, unknown>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Like useState, but the value outlives the component. */
export function useKeptState<T>(key: string) {
  const value = useSyncExternalStore(subscribe, () => store.get(key) as T | undefined);
  const set = (next: T | undefined) => {
    if (next === undefined) store.delete(key);
    else store.set(key, next);
    for (const listener of listeners) listener();
  };
  return [value, set] as const;
}

/**
 * Text being edited; it only exists while it differs from `base`, what the user
 * started from. `base` tells them when somebody else changed it meanwhile.
 */
export function useDraft(key: string, current: string) {
  const [draft, setDraft] = useKeptState<{ base: string; value: string }>(key);
  return {
    value: draft?.value ?? current,
    dirty: draft !== undefined,
    changedElsewhere: draft !== undefined && draft.base !== current,
    edit: (value: string) => {
      const base = draft?.base ?? current;
      setDraft(value === base ? undefined : { base, value });
    },
    discard: () => setDraft(undefined),
  };
}
