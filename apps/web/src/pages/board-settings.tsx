import type { Board, BoardUpdate } from '@ashlar/shared';
import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import type { FormEvent } from 'react';
import { BoardFields, DescriptionField, readBoardFields } from '../components/board-fields.tsx';
import { ArchiveSettings } from '../components/settings/archive.tsx';
import { CleanupSettings } from '../components/settings/cleanup.tsx';
import { LabelSettings } from '../components/settings/labels.tsx';
import { SprintSettings } from '../components/settings/sprints.tsx';
import { StatusSettings } from '../components/settings/statuses.tsx';
import { TrashSettings } from '../components/settings/trash.tsx';
import { Button, ErrorText, Field, Input, Select } from '../components/ui.tsx';
import { errorMessage } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { boardQuery, keys, useApiMutation } from '../lib/queries.ts';

const TIME_ZONES = Intl.supportedValuesOf('timeZone');

function GeneralSettings({ board }: { board: Board }) {
  const save = useApiMutation([keys.board(board.key), keys.boards]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body: BoardUpdate = {
      ...readBoardFields(data),
      description: String(data.get('description')),
      timezone: String(data.get('timezone')),
    };
    save.mutate({ path: `/boards/${board.key}`, method: 'PATCH', body });
  }

  return (
    <form onSubmit={submit} onChange={() => save.isSuccess && save.reset()} className="space-y-4">
      <h2 className="text-lg font-medium">{t.boards.details}</h2>
      <Field label={t.common.key} hint={t.boards.keyHint}>
        <Input value={board.key} readOnly />
      </Field>
      <Field label={t.common.name}>
        <Input name="name" required maxLength={80} defaultValue={board.name} />
      </Field>
      <DescriptionField board={board} />
      <BoardFields board={board} />
      <Field label={t.boards.timezone}>
        <Select name="timezone" defaultValue={board.timezone}>
          {[...new Set([board.timezone, ...TIME_ZONES])].map((zone) => (
            <option key={zone}>{zone}</option>
          ))}
        </Select>
      </Field>
      <ErrorText>{save.error && errorMessage(save.error)}</ErrorText>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={save.isPending}>
          {t.boards.saveChanges}
        </Button>
        <output className="text-muted">{save.isSuccess && t.boards.saved}</output>
      </div>
    </form>
  );
}

export function BoardSettingsPage() {
  const { key } = useParams({ from: '/shell/b/$key/ajustes' });
  const board = useQuery(boardQuery(key));
  return (
    <main className="max-w-2xl space-y-8 p-4 sm:p-6">
      <h1 className="text-xl font-medium break-words">
        {t.boards.settingsOf(board.data?.name ?? key)}
      </h1>
      <ErrorText>{board.error && errorMessage(board.error)}</ErrorText>
      {board.data && (
        // Remounted per board so that uncontrolled fields do not keep old values.
        <div key={board.data.id} className="space-y-8">
          <GeneralSettings board={board.data} />
          <SprintSettings board={board.data} />
          <CleanupSettings board={board.data} />
          <StatusSettings board={board.data} />
          <LabelSettings board={board.data} />
          <TrashSettings board={board.data} />
          <ArchiveSettings board={board.data} />
        </div>
      )}
    </main>
  );
}
