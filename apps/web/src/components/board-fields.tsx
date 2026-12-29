import type { Board } from '@ashlar/shared';
import { useQuery } from '@tanstack/react-query';
import { t } from '../lib/i18n.ts';
import { agentsQuery } from '../lib/queries.ts';
import { Field, Input, Select, Textarea } from './ui.tsx';

/** Settings shared by the new board dialog and the settings page (uncontrolled). */
export function BoardFields({ board }: { board?: Board }) {
  const agents = useQuery(agentsQuery);
  return (
    <>
      <Field label={t.common.agent}>
        {/* Remounted when the list arrives so the current agent gets selected. */}
        <Select
          name="agent"
          key={agents.data ? 'ready' : 'loading'}
          defaultValue={board?.agent?.slug}
        >
          <option value="">{t.common.none}</option>
          {agents.data?.map((agent) => (
            <option key={agent.id} value={agent.slug}>
              {agent.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t.boards.repoPath} hint={t.boards.repoPathHint}>
        <Input name="repoPath" maxLength={500} defaultValue={board?.repoPath ?? ''} />
      </Field>
      <Field label={t.boards.remoteUrl}>
        <Input name="remoteUrl" maxLength={500} defaultValue={board?.remoteUrl ?? ''} />
      </Field>
      <Field label={t.boards.defaultBranch}>
        <Input
          name="defaultBranch"
          required
          maxLength={200}
          defaultValue={board?.defaultBranch ?? 'main'}
        />
      </Field>
      <Field label={t.boards.branchTemplate} hint={t.boards.branchTemplateHint}>
        <Input
          name="branchTemplate"
          required
          maxLength={200}
          pattern=".*\{(key|number)\}.*"
          title={t.boards.branchTemplateError}
          defaultValue={board?.branchTemplate ?? 'task/{key}-{slug}'}
        />
      </Field>
    </>
  );
}

export function DescriptionField({ board }: { board?: Board }) {
  return (
    <Field label={t.common.description}>
      <Textarea name="description" rows={3} maxLength={2000} defaultValue={board?.description} />
    </Field>
  );
}

export function readBoardFields(data: FormData) {
  const text = (name: string) => String(data.get(name) ?? '').trim();
  return {
    name: text('name'),
    agent: text('agent') || null,
    repoPath: text('repoPath') || null,
    remoteUrl: text('remoteUrl') || null,
    defaultBranch: text('defaultBranch'),
    branchTemplate: text('branchTemplate'),
  };
}
