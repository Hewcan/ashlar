import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { Backlog } from '../components/backlog/backlog.tsx';
import { MoveError } from '../components/board/controls.tsx';
import { useBoardTasks } from '../components/board/use-move.ts';
import { ErrorText } from '../components/ui.tsx';
import { errorMessage } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { boardQuery, sprintsQuery } from '../lib/queries.ts';

export function BacklogPage() {
  const { key } = useParams({ from: '/shell/b/$key/backlog' });
  return <BacklogView key={key} boardKey={key} />;
}

function BacklogView({ boardKey }: { boardKey: string }) {
  const board = useQuery(boardQuery(boardKey));
  const sprints = useQuery({ ...sprintsQuery(boardKey), refetchInterval: 60_000 });
  const { tasks, move, onDragChange } = useBoardTasks(boardKey);
  const error = board.error ?? tasks.error ?? sprints.error;

  return (
    <main className="max-w-4xl space-y-3 p-3 sm:p-4">
      <h1 className="text-xl font-medium break-words">
        {t.backlog.titleOf(board.data?.name ?? boardKey)}
      </h1>
      <ErrorText>{error && errorMessage(error)}</ErrorText>
      <MoveError move={move} />
      {board.data && !board.data.sprintsEnabled && (
        <p className="text-muted">
          {t.common.sprintsDisabled}{' '}
          <Link
            to="/b/$key/ajustes"
            params={{ key: boardKey }}
            className="text-accent-text underline"
          >
            {t.common.sprintsEnable}
          </Link>
        </p>
      )}
      {board.data && tasks.data && sprints.data ? (
        <Backlog
          board={board.data}
          sprints={sprints.data}
          tasks={tasks.data}
          move={move}
          onDragChange={onDragChange}
        />
      ) : (
        !error && <p className="text-muted">{t.common.loading}</p>
      )}
    </main>
  );
}
