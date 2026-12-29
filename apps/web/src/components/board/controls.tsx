import type { DraggableAttributes, DraggableSyntheticListeners } from '@dnd-kit/core';
import { ArrowRightLeft, GripVertical } from 'lucide-react';
import { useState } from 'react';
import type { DOMAttributes, Ref } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import { Button, Dialog } from '../ui.tsx';

const iconButton = 'grid size-9 shrink-0 place-items-center rounded-lg hover:bg-border/40';

/** The whole item drags with mouse and touch; the keyboard uses the handle. */
export function splitListeners(listeners: DraggableSyntheticListeners) {
  const { onKeyDown, ...pointer } = (listeners ?? {}) as DOMAttributes<HTMLElement>;
  return { onKeyDown, pointer };
}

export function DragHandle({
  taskKey,
  ref,
  attributes,
  onKeyDown,
}: {
  taskKey: string;
  ref: Ref<HTMLButtonElement>;
  attributes: DraggableAttributes;
  onKeyDown: DOMAttributes<HTMLElement>['onKeyDown'];
}) {
  return (
    <button
      type="button"
      ref={ref}
      {...attributes}
      onKeyDown={onKeyDown}
      aria-label={t.board.dragTask(taskKey)}
      className={`${iconButton} cursor-grab`}
    >
      <GripVertical size={14} aria-hidden />
    </button>
  );
}

/** Moving without dragging. Not a <select>: some browsers change it with every arrow key. */
export function MoveMenu({
  taskKey,
  options,
  onSelect,
}: {
  taskKey: string;
  options: (readonly [string, string])[];
  onSelect: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    // Keeps the button and the dialog from starting a drag.
    <span
      role="presentation"
      className="contents"
      onMouseDown={(event) => event.stopPropagation()}
      onTouchStart={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={t.board.moveTaskTo(taskKey)}
        title={t.board.moveTo}
        onClick={() => setOpen(true)}
        className={iconButton}
      >
        <ArrowRightLeft size={14} aria-hidden />
      </button>
      {open && (
        <Dialog
          title={t.board.moveTaskTo(taskKey)}
          onClose={() => setOpen(false)}
          className="w-full max-w-xs text-sm"
        >
          <ul className="space-y-1">
            {options.map(([value, label]) => (
              <li key={value}>
                <Button
                  className="w-full !justify-start text-left pointer-coarse:min-h-11"
                  onClick={() => {
                    setOpen(false);
                    onSelect(value);
                  }}
                >
                  {label}
                </Button>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </span>
  );
}

export function MoveError({ move }: { move: { error: Error | null; reset: () => void } }) {
  if (!move.error) return null;
  return (
    <div role="alert" className="flex items-center gap-2 text-danger">
      <p>
        {t.board.moveFailed} {errorMessage(move.error)}
      </p>
      <Button variant="ghost" onClick={move.reset}>
        {t.common.close}
      </Button>
    </div>
  );
}
