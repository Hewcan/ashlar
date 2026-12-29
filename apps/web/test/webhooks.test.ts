import { expect, it } from 'vitest';
import { setLanguage } from '../src/lib/i18n.ts';
import { cleanRule, describeRule } from '../src/lib/webhooks.ts';
import type { RuleDraft, RuleNames } from '../src/lib/webhooks.ts';

const rule: RuleDraft = {
  event: 'task.status_changed',
  fromStatusId: 's1',
  toStatusId: 's2',
  labelId: 'l1',
  assignee: 'user',
  ignoreApiKeyId: 'k1',
};
const names: RuleNames = {
  statuses: new Map([
    ['s1', 'En curso'],
    ['s2', 'Por revisar'],
  ]),
  labels: new Map([['l1', 'web']]),
  assignees: new Map([['user', 'Yo']]),
  apiKeys: new Map([['k1', 'n8n']]),
};

it('describes a rule in Spanish', async () => {
  await setLanguage('es');
  expect(describeRule(rule, names)).toBe(
    'Cuando una tarea pase de En curso a Por revisar con etiqueta web y responsable Yo, salvo cambios de la API key n8n',
  );
  expect(describeRule(cleanRule({ ...rule, event: 'sprint.closed' }), names)).toBe(
    'Cuando se cierre un sprint, salvo cambios de la API key n8n',
  );
});

it('drops the fields that do not apply to the event', () => {
  expect(cleanRule({ ...rule, event: 'comment.added' })).toMatchObject({
    fromStatusId: null,
    toStatusId: null,
    labelId: 'l1',
    assignee: 'user',
  });
  expect(cleanRule({ ...rule, event: 'sprint.started' })).toMatchObject({
    labelId: null,
    assignee: null,
    ignoreApiKeyId: 'k1',
  });
});
