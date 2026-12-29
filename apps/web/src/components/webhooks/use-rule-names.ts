import type { Board } from '@ashlar/shared';
import { useQuery } from '@tanstack/react-query';
import { t } from '../../lib/i18n.ts';
import { agentsQuery, apiKeysQuery } from '../../lib/queries.ts';
import type { RuleNames } from '../../lib/webhooks.ts';

export function useRuleNames(board: Board): RuleNames {
  const agents = useQuery(agentsQuery);
  const apiKeys = useQuery(apiKeysQuery);
  return {
    statuses: new Map(board.statuses.map((status) => [status.id, status.name])),
    labels: new Map(board.labels.map((label) => [label.id, label.name])),
    assignees: new Map([
      ['user', t.common.me],
      ...(agents.data ?? []).map((agent) => [agent.slug, agent.name] as const),
    ]),
    apiKeys: new Map(apiKeys.data?.map((key) => [key.id, key.name])),
  };
}
