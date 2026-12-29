import type { Board, Sprint, TaskSummary } from '@ashlar/shared';
import { DndContext, DragOverlay } from '@dnd-kit/core';
import { useNavigate } from '@tanstack/react-router';
import { backlogMove, sectionOf, sectionsFor } from '../../lib/backlog.ts';
import type { Section } from '../../lib/backlog.ts';
import { t } from '../../lib/i18n.ts';
import { byRank, groupTasks, sendTo } from '../../lib/order.ts';
import type { Columns } from '../../lib/order.ts';
import { QuickCreate } from '../board/quick-create.tsx';
import { useDrag } from '../board/use-drag.ts';
import type { useMove } from '../board/use-move.ts';
import { RowContent, rowClass, SortableRow } from './row.tsx';
import { BacklogSection } from './section.tsx';

export function Backlog({
  board,
  sprints,
  tasks,
  move,
  onDragChange,
}: {
  board: Board;
  sprints: Sprint[];
  tasks: TaskSummary[];
  move: ReturnType<typeof useMove>;
  onDragChange: (dragging: boolean) => void;
}) {
  const navigate = useNavigate();
  const enabled = board.sprintsEnabled;
  const sections = sectionsFor(enabled, sprints);
  const byKey = new Map(tasks.map((task) => [task.key, task]));
  // Finished tasks are folded away in sprint sections, so they are not sortable.
  const listed = tasks.filter((task) => task.status.category !== 'done');
  const title = (id: string) => sections.find((section) => section.id === id)?.title ?? '';

  const open = (key: string) =>
    void navigate({ to: '.', search: (previous) => ({ ...previous, task: key }) });

  function submit(next: Columns, key: string) {
    const task = byKey.get(key);
    const request = task && backlogMove(next, task, sections, board.statuses, enabled);
    if (request) move.mutate(request);
  }

  const { columns, draggedKey, contextProps } = useDrag({
    base: groupTasks(
      sections.map((section) => section.id),
      listed,
      (task) => sectionOf(task, enabled),
    ),
    listName: title,
    onDrop: submit,
    onDragChange,
  });
  const dragged = draggedKey ? byKey.get(draggedKey) : undefined;

  const createValues = (section: Section) => {
    if (enabled) return { sprint: section.sprint?.id ?? null };
    const category = section.id === 'backlog' ? 'backlog' : 'todo';
    return { status: board.statuses.find((status) => status.category === category)?.id };
  };

  return (
    <DndContext {...contextProps}>
      <div className="space-y-3">
        {sections.map((section) => {
          const own = tasks.filter((task) => sectionOf(task, enabled) === section.id);
          const keysHere = columns[section.id] ?? [];
          return (
            <BacklogSection
              key={section.id}
              section={section}
              timezone={board.timezone}
              taskKeys={keysHere}
              tasks={own}
              finished={own.filter((task) => task.status.category === 'done').sort(byRank)}
              onOpen={open}
              footer={
                <QuickCreate
                  board={board.key}
                  where={section.title}
                  values={createValues(section)}
                />
              }
            >
              {keysHere.map((key) => {
                const task = byKey.get(key);
                return (
                  task && (
                    <SortableRow
                      key={key}
                      task={task}
                      targets={[
                        ['top', t.backlog.topOfSection],
                        ...sections
                          .filter((item) => item.id !== section.id)
                          .map((item) => [item.id, item.title] as const),
                      ]}
                      onOpen={() => open(key)}
                      onMove={(value) =>
                        submit(
                          sendTo(
                            columns,
                            key,
                            value === 'top' ? section.id : value,
                            value === 'top',
                          ),
                          key,
                        )
                      }
                    />
                  )
                );
              })}
            </BacklogSection>
          );
        })}
      </div>
      <DragOverlay>
        {dragged && (
          <div className={`${rowClass} shadow-lg`}>
            <RowContent task={dragged} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
