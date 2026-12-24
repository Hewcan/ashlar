import type { SprintSummary } from '@ashlar/shared';
import { Link } from '@tanstack/react-router';

function Progress({ label, done, total }: { label: string; done: number; total: number }) {
  const percent = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="space-y-1">
      <span className="flex justify-between gap-2">
        <span className="font-medium">{label}</span>
        <span>
          {done} de {total} ({percent} %)
        </span>
      </span>
      <progress
        aria-label={`${label}: ${done} de ${total} finalizadas`}
        className="h-3 w-full accent-accent"
        value={done}
        max={total || 1}
      />
    </div>
  );
}

function Breakdown({ title, names }: { title: string; names: string[] }) {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-medium">{title}</h2>
      <ul className="space-y-1.5">
        {[...counts].map(([name, count]) => (
          <li key={name}>
            <span className="flex justify-between gap-2">
              <span className="min-w-0 truncate">{name}</span>
              <span>{count}</span>
            </span>
            <span aria-hidden className="block h-1.5 rounded-full bg-border/50">
              <span
                className="block h-full rounded-full bg-accent"
                style={{ width: `${(count / names.length) * 100}%` }}
              />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TaskList({ title, tasks }: { title: string; tasks: SprintSummary['tasks'] }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-medium">
        {title} ({tasks.length})
      </h2>
      {tasks.length === 0 && <p className="text-muted">Ninguna.</p>}
      <ul className="divide-y divide-border">
        {tasks.map((task) => (
          <li key={task.key}>
            <Link
              to="."
              search={(previous) => ({ ...previous, task: task.key })}
              className="flex min-h-9 flex-wrap items-center gap-x-2 py-1"
            >
              <span className="text-xs text-muted">{task.key}</span>
              <span className="min-w-0 flex-1 break-words">{task.title}</span>
              <span className="text-xs text-muted">
                {task.status}
                {task.estimate !== null && ` · ${task.estimate} pt`}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Summary({
  summary,
  assigneeName,
}: {
  summary: SprintSummary;
  assigneeName: (assignee: string | null) => string;
}) {
  const { tasks } = summary;
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Progress label="Tareas" done={summary.completed} total={summary.total} />
        <Progress label="Puntos" done={summary.completedPoints} total={summary.totalPoints} />
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        <Breakdown title="Por estado" names={tasks.map((task) => task.status)} />
        <Breakdown
          title="Por responsable"
          names={tasks.map((task) => assigneeName(task.assignee))}
        />
      </div>
      <TaskList title="Sin terminar" tasks={tasks.filter((task) => task.category !== 'done')} />
      <TaskList title="Finalizadas" tasks={tasks.filter((task) => task.category === 'done')} />
    </div>
  );
}
