import { CLEANUP_OUTCOMES, MERGE_STATUSES } from '@ashlar/shared';
import type { CleanupItem, CleanupResultInput } from '@ashlar/shared';
import type { FormEvent } from 'react';
import { errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import { keys, useApiMutation } from '../../lib/queries.ts';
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
    <Dialog title={t.branches.resultOf(item.task)} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="break-all">
          {t.common.branch} <code>{item.branch}</code>
        </p>
        {(['local', 'remote'] as const).map((name) => (
          <Field key={name} label={name === 'local' ? t.common.localBranch : t.common.remoteBranch}>
            <Select name={name} required defaultValue="">
              <option value="" disabled>
                {t.branches.chooseResult}
              </option>
              {CLEANUP_OUTCOMES.map((outcome) => (
                <option key={outcome} value={outcome}>
                  {t.branches.outcomes[outcome]}
                </option>
              ))}
            </Select>
          </Field>
        ))}
        <Field label={t.branches.reason} hint={t.branches.reasonHint}>
          <Textarea name="reason" rows={2} maxLength={1000} />
        </Field>
        <Field label={t.branches.checkedMerge}>
          <Select name="mergeStatus" defaultValue="">
            <option value="">{t.branches.notChecked}</option>
            {MERGE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {t.mergeStatuses[status]}
              </option>
            ))}
          </Select>
        </Field>
        <ErrorText>{save.error && errorMessage(save.error)}</ErrorText>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t.common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={save.isPending}>
            {t.branches.submit}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
