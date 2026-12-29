import type { Board, BoardUpdate } from '@ashlar/shared';
import { useState } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import { keys, useApiMutation } from '../../lib/queries.ts';
import { ConfirmDialog, ErrorText, Field, Input } from '../ui.tsx';

const checkRow = 'flex min-h-9 cursor-pointer items-center gap-2';

export function CleanupSettings({ board }: { board: Board }) {
  const save = useApiMutation([keys.board(board.key), ['cleanup', board.key]]);
  const [confirming, setConfirming] = useState(false);
  const patch = (body: BoardUpdate) =>
    save.mutate({ path: `/boards/${board.key}`, method: 'PATCH', body });

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium">{t.cleanupSettings.title}</h2>
      <label className={checkRow}>
        <input
          type="checkbox"
          className="size-5 accent-accent"
          checked={board.cleanupEnabled}
          disabled={save.isPending}
          onChange={(event) => patch({ cleanupEnabled: event.target.checked })}
        />
        {t.cleanupSettings.enable}
      </label>
      {board.cleanupEnabled && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t.cleanupSettings.afterDays}>
              <Input
                key={board.cleanupAfterDays}
                type="number"
                min={0}
                max={3650}
                step={1}
                required
                defaultValue={board.cleanupAfterDays}
                onBlur={(event) => {
                  const input = event.target;
                  if (!input.reportValidity()) return;
                  const days = Number(input.value);
                  if (days !== board.cleanupAfterDays) patch({ cleanupAfterDays: days });
                }}
              />
            </Field>
            <Field label={t.cleanupSettings.time} hint={board.timezone}>
              <Input
                key={board.cleanupTime}
                type="time"
                required
                defaultValue={board.cleanupTime}
                onBlur={(event) => {
                  const { value } = event.target;
                  if (value && value !== board.cleanupTime) patch({ cleanupTime: value });
                }}
              />
            </Field>
          </div>
          <label className={checkRow}>
            <input
              type="checkbox"
              className="size-5 accent-accent"
              checked={board.cleanupDeleteUnmerged}
              disabled={save.isPending}
              onChange={(event) => {
                if (event.target.checked) setConfirming(true);
                else patch({ cleanupDeleteUnmerged: false });
              }}
            />
            {t.cleanupSettings.allowUnmerged}
          </label>
        </>
      )}
      <ErrorText>{save.error && errorMessage(save.error)}</ErrorText>
      {confirming && (
        <ConfirmDialog
          title={t.cleanupSettings.unmergedTitle}
          confirmLabel={t.cleanupSettings.allow}
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            patch({ cleanupDeleteUnmerged: true });
          }}
        >
          <p>{t.cleanupSettings.unmergedWarning}</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
