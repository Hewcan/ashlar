import type { DraggableAttributes, DraggableSyntheticListeners } from '@dnd-kit/core';
import { ArrowRightLeft, GripVertical } from 'lucide-react';
import type { DOMAttributes, Ref } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import { Button } from '../ui.tsx';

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

/** Moving without dragging. */
export function MoveMenu({
  taskKey,
  options,
  onSelect,
}: {
  taskKey: string;
  options: (readonly [string, string])[];
  onSelect: (value: string) => void;
}) {
  return (
    <span className={`${iconButton} relative outline-accent focus-within:outline-2`}>
      <ArrowRightLeft size={14} aria-hidden />
      <select
        aria-label={t.board.moveTaskTo(taskKey)}
        title={t.board.moveTo}
        value=""
        onChange={(event) => onSelect(event.target.value)}
        // Keeps the menu from starting a drag.
        onMouseDown={(event) => event.stopPropagation()}
        onTouchStart={(event) => event.stopPropagation()}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        <option value="" disabled>
          {t.board.moveTo}
        </option>
        {options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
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
