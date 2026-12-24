import { SPRINT_CARRYOVERS } from '@ashlar/shared';
import type { Board, BoardUpdate } from '@ashlar/shared';
import { useState } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { keys, useApiMutation } from '../../lib/queries.ts';
import { ConfirmDialog, ErrorText, Field, Input, Select } from '../ui.tsx';

const CARRYOVER_LABELS = { next_sprint: 'Al siguiente sprint', backlog: 'Al backlog' };
const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

export function SprintSettings({ board }: { board: Board }) {
  const save = useApiMutation([
    keys.board(board.key),
    keys.boards,
    keys.tasks(board.key),
    keys.sprints(board.key),
  ]);
  const [confirming, setConfirming] = useState(false);
  const patch = (body: BoardUpdate) =>
    save.mutate({ path: `/boards/${board.key}`, method: 'PATCH', body });

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium">Sprints</h2>
      <label className="flex min-h-9 cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          className="size-5 accent-accent"
          checked={board.sprintsEnabled}
          disabled={save.isPending}
          onChange={(event) => {
            if (event.target.checked) patch({ sprintsEnabled: true });
            else setConfirming(true);
          }}
        />
        Usar sprints semanales en este tablero
      </label>
      {board.sprintsEnabled && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Lo pendiente pasa">
            <Select
              value={board.sprintCarryover}
              onChange={(event) =>
                patch({ sprintCarryover: event.target.value as Board['sprintCarryover'] })
              }
            >
              {SPRINT_CARRYOVERS.map((value) => (
                <option key={value} value={value}>
                  {CARRYOVER_LABELS[value]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Día de inicio">
            <Select
              value={board.sprintStartDay}
              onChange={(event) => patch({ sprintStartDay: Number(event.target.value) })}
            >
              {DAYS.map((day, index) => (
                <option key={day} value={index + 1}>
                  {day}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Hora de inicio" hint={board.timezone}>
            <Input
              key={board.sprintStartTime}
              type="time"
              required
              defaultValue={board.sprintStartTime}
              onBlur={(event) => {
                const { value } = event.target;
                if (value && value !== board.sprintStartTime) patch({ sprintStartTime: value });
              }}
            />
          </Field>
        </div>
      )}
      <ErrorText>{save.error && errorMessage(save.error)}</ErrorText>
      {confirming && (
        <ConfirmDialog
          title="Desactivar los sprints"
          confirmLabel="Desactivar"
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            patch({ sprintsEnabled: false });
          }}
        >
          <p>El sprint activo se cerrará.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
