import { DEFAULT_STATUSES, STATUS_CATEGORIES } from '@ashlar/shared';
import type { Board, Status, StatusCategory } from '@ashlar/shared';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, GripVertical, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError, errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import { keys, useApiMutation } from '../../lib/queries.ts';
import { StatusIcon } from '../icons.tsx';
import { Button, ConfirmDialog, ErrorText, Field, Input, Select } from '../ui.tsx';

type Write = ReturnType<typeof useApiMutation>;

const CategoryOptions = () =>
  STATUS_CATEGORIES.map((category) => (
    <option key={category} value={category}>
      {t.categories[category]}
    </option>
  ));

function StatusRow({
  status,
  path,
  write,
  onStep,
  first,
  last,
  onDelete,
}: {
  status: Status;
  path: string;
  write: Write;
  onStep: (step: -1 | 1) => void;
  first: boolean;
  last: boolean;
  onDelete: () => void;
}) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition } =
    useSortable({ id: status.id });
  const patch = (body: Partial<Status>) =>
    write.mutate({ path: `${path}/${status.id}`, method: 'PATCH', body });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface p-2"
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={t.statusSettings.reorder(status.name)}
        className="grid size-9 cursor-grab touch-none place-items-center text-muted"
      >
        <GripVertical size={16} aria-hidden />
      </button>
      <StatusIcon category={status.category} color={status.color} />
      <Input
        key={status.name}
        aria-label={t.common.nameOf(status.name)}
        className="min-w-32 flex-1"
        maxLength={80}
        defaultValue={status.name}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
        onBlur={(event) => {
          const name = event.target.value.trim();
          if (!name) event.target.value = status.name;
          else if (name !== status.name) patch({ name });
        }}
      />
      <input
        key={status.color}
        type="color"
        aria-label={t.common.colorOf(status.name)}
        className="size-9 cursor-pointer rounded-lg border border-border bg-bg"
        defaultValue={status.color}
        onBlur={(event) => {
          if (event.target.value !== status.color.toLowerCase()) {
            patch({ color: event.target.value });
          }
        }}
      />
      <Select
        aria-label={t.statusSettings.categoryOf(status.name)}
        className="!w-auto"
        value={status.category}
        onChange={(event) => patch({ category: event.target.value as StatusCategory })}
      >
        <CategoryOptions />
      </Select>
      <div className="ml-auto flex">
        <Button
          variant="ghost"
          aria-label={t.statusSettings.moveUp(status.name)}
          disabled={first}
          onClick={() => onStep(-1)}
        >
          <ArrowUp size={16} aria-hidden />
        </Button>
        <Button
          variant="ghost"
          aria-label={t.statusSettings.moveDown(status.name)}
          disabled={last}
          onClick={() => onStep(1)}
        >
          <ArrowDown size={16} aria-hidden />
        </Button>
        <Button variant="ghost" aria-label={t.common.deleteItem(status.name)} onClick={onDelete}>
          <Trash2 size={16} aria-hidden />
        </Button>
      </div>
    </li>
  );
}

function DeleteStatus({
  board,
  status,
  onClose,
}: {
  board: Board;
  status: Status;
  onClose: () => void;
}) {
  const remove = useApiMutation([keys.board(board.key), keys.tasks(board.key)]);
  const [moveTo, setMoveTo] = useState('');
  // The server tells whether there are tasks that need a destination.
  const [needsTarget, setNeedsTarget] = useState(false);

  function confirm() {
    remove.mutate(
      {
        path: `/boards/${board.key}/statuses/${status.id}/delete`,
        method: 'POST',
        body: moveTo ? { moveTo } : {},
      },
      {
        onSuccess: onClose,
        onError: (error) => {
          if (error instanceof ApiError && error.problem.code === 'status_has_tasks') {
            setNeedsTarget(true);
          }
        },
      },
    );
  }

  return (
    <ConfirmDialog
      title={t.statusSettings.deleteTitle(status.name)}
      confirmLabel={t.common.delete}
      disabled={remove.isPending || (needsTarget && !moveTo)}
      onClose={onClose}
      onConfirm={confirm}
    >
      {needsTarget ? (
        <Field label={t.statusSettings.moveTasksTo}>
          <Select value={moveTo} onChange={(event) => setMoveTo(event.target.value)}>
            <option value="">{t.statusSettings.choose}</option>
            {board.statuses
              .filter((item) => item.id !== status.id)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </Select>
        </Field>
      ) : (
        <p>{t.common.noUndo}</p>
      )}
      <ErrorText>{remove.error && errorMessage(remove.error)}</ErrorText>
    </ConfirmDialog>
  );
}

export function StatusSettings({ board }: { board: Board }) {
  const queryClient = useQueryClient();
  const write = useApiMutation([keys.board(board.key), keys.tasks(board.key)]);
  const [deleting, setDeleting] = useState<Status | null>(null);
  const path = `/boards/${board.key}/statuses`;
  const ids = board.statuses.map((status) => status.id);
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function reorder(from: number, to: number) {
    const statuses = arrayMove(board.statuses, from, to);
    queryClient.setQueryData(keys.board(board.key), { ...board, statuses });
    write.mutate({
      path: `${path}/order`,
      method: 'PUT',
      body: { ids: statuses.map((status) => status.id) },
    });
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const category = data.get('category') as StatusCategory;
    const color = DEFAULT_STATUSES.find((status) => status.category === category)!.color;
    write.mutate(
      { path, method: 'POST', body: { name: data.get('name'), category, color } },
      { onSuccess: () => form.reset() },
    );
  }

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium">{t.statusSettings.title}</h2>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        accessibility={{
          screenReaderInstructions: { draggable: t.statusSettings.instructions },
          announcements: {
            onDragStart: () => t.statusSettings.pickedUp,
            onDragOver: ({ over }) =>
              over
                ? t.statusSettings.position(ids.indexOf(String(over.id)) + 1, ids.length)
                : undefined,
            onDragEnd: () => t.statusSettings.dropped,
            onDragCancel: () => t.statusSettings.cancelled,
          },
        }}
        onDragEnd={({ active, over }) => {
          if (over && active.id !== over.id) {
            reorder(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
          }
        }}
      >
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ul className="space-y-2">
            {board.statuses.map((status, index) => (
              <StatusRow
                key={status.id}
                status={status}
                path={path}
                write={write}
                first={index === 0}
                last={index === ids.length - 1}
                onStep={(step) => reorder(index, index + step)}
                onDelete={() => setDeleting(status)}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      <form onSubmit={create} className="flex flex-wrap gap-2">
        <Input
          name="name"
          required
          maxLength={80}
          placeholder={t.statusSettings.new}
          aria-label={t.statusSettings.newName}
          className="min-w-40 flex-1"
        />
        <Select
          name="category"
          defaultValue="todo"
          aria-label={t.statusSettings.newCategory}
          className="!w-auto"
        >
          <CategoryOptions />
        </Select>
        <Button type="submit">{t.statusSettings.add}</Button>
      </form>
      <ErrorText>{write.error && errorMessage(write.error)}</ErrorText>
      {deleting && (
        <DeleteStatus board={board} status={deleting} onClose={() => setDeleting(null)} />
      )}
    </section>
  );
}
