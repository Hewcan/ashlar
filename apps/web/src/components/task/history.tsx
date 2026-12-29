import { useQuery } from '@tanstack/react-query';
import { errorMessage } from '../../lib/api.ts';
import { t } from '../../lib/i18n.ts';
import { activityQuery, POLL_MS } from '../../lib/queries.ts';
import { actorText, changeText, formatDate } from '../../lib/text.ts';
import { ErrorText } from '../ui.tsx';

export function History({ taskKey }: { taskKey: string }) {
  const activity = useQuery({ ...activityQuery(taskKey), refetchInterval: POLL_MS });
  return (
    <>
      <ErrorText>{activity.error && errorMessage(activity.error)}</ErrorText>
      <ol className="space-y-3">
        {activity.data?.map((entry) => (
          <li key={entry.id} className="border-l-2 border-border pl-3">
            <p>
              <span className="font-medium">{actorText(entry.actor)}</span>{' '}
              {t.task.actions[entry.action]}
            </p>
            {entry.changes.length > 0 && (
              <ul className="break-words">
                {entry.changes.map((change) => (
                  <li key={change.field}>{changeText(change)}</li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted">{formatDate(entry.createdAt)}</p>
          </li>
        ))}
      </ol>
    </>
  );
}
