import { CLEANUP_OUTCOMES, MERGE_STATUSES } from '@ashlar/shared';
import type { CleanupItem, CleanupResultInput } from '@ashlar/shared';
import type { FormEvent } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { keys, useApiMutation } from '../../lib/queries.ts';
import { MERGE_LABELS, OUTCOME_LABELS } from '../../lib/text.ts';
import { Button, Dialog, ErrorText, Field, Select, Textarea } from '../ui.tsx';

export function ResultDialog({ item, onClose }: { item: CleanupItem; onClose: () => void }) {
  const save = useApiMutation([
    ['cleanup', item.board],
    keys.task(item.task),
    keys.activity(item.task),
    keys.tasks(item.board),
  ]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const reason = String(data.get('reason')).trim();
    const mergeStatus = String(data.get('mergeStatus'));
    const body = {
      branch: item.branch,
      local: data.get('local'),
      remote: data.get('remote'),
      ...(reason ? { reason } : {}),
      ...(mergeStatus ? { mergeStatus } : {}),
    } as CleanupResultInput;
    save.mutate(
      { path: `/tasks/${item.task}/cleanup-result`, method: 'POST', body },
      { onSuccess: onClose },
    );
  }

  return (
    <Dialog title={`Resultado de ${item.task}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="break-all">
          Rama <code>{item.branch}</code>
        </p>
        {(['local', 'remote'] as const).map((name) => (
          <Field key={name} label={name === 'local' ? 'Rama local' : 'Rama remota'}>
            <Select name={name} required defaultValue="">
              <option value="" disabled>
                Elige un resultado
              </option>
              {CLEANUP_OUTCOMES.map((outcome) => (
                <option key={outcome} value={outcome}>
                  {OUTCOME_LABELS[outcome]}
                </option>
              ))}
            </Select>
          </Field>
        ))}
        <Field label="Motivo (opcional)" hint="Por qué se ha omitido o ha fallado.">
          <Textarea name="reason" rows={2} maxLength={1000} />
        </Field>
        <Field label="Estado de fusión comprobado">
          <Select name="mergeStatus" defaultValue="">
            <option value="">No se ha comprobado</option>
            {MERGE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {MERGE_LABELS[status]}
              </option>
            ))}
          </Select>
        </Field>
        <ErrorText>{save.error && errorMessage(save.error)}</ErrorText>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" disabled={save.isPending}>
            Registrar
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
