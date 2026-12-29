import { SPRINT_CARRYOVERS } from '@ashlar/shared';
import type { Board, BoardUpdate } from '@ashlar/shared';
import { useState } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import { keys, useApiMutation } from '../../lib/queries.ts';
import { weekdayName } from '../../lib/text.ts';
import { ConfirmDialog, ErrorText, Field, Input, Select } from '../ui.tsx';

/** ISO weekdays: 1 is Monday. */
const DAYS = [1, 2, 3, 4, 5, 6, 7];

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
      <h2 className="text-lg font-medium">{t.sprintSettings.title}</h2>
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
        {t.sprintSettings.enable}
      </label>
      {board.sprintsEnabled && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t.sprintSettings.carryover}>
            <Select
              value={board.sprintCarryover}
              onChange={(event) =>
                patch({ sprintCarryover: event.target.value as Board['sprintCarryover'] })
              }
            >
              {SPRINT_CARRYOVERS.map((value) => (
                <option key={value} value={value}>
                  {t.sprintSettings.carryovers[value]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t.sprintSettings.startDay}>
            <Select
              value={board.sprintStartDay}
              onChange={(event) => patch({ sprintStartDay: Number(event.target.value) })}
            >
              {DAYS.map((day) => (
                <option key={day} value={day}>
                  {weekdayName(day)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t.sprintSettings.startTime} hint={board.timezone}>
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
          title={t.sprintSettings.disableTitle}
          confirmLabel={t.sprintSettings.disable}
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            patch({ sprintsEnabled: false });
          }}
        >
          <p>{t.sprintSettings.disableWarning}</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
