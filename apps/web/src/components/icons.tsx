import type { Priority, StatusCategory } from '@ashlar/shared';
import {
  ArrowDown,
  ArrowUp,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleX,
  Equal,
  Eye,
  TriangleAlert,
} from 'lucide-react';
import { PRIORITY_LABELS } from '../lib/text.ts';

const CATEGORY_ICONS = {
  backlog: CircleDashed,
  blocked: CircleX,
  todo: Circle,
  in_progress: CircleDot,
  review: Eye,
  done: CircleCheck,
} satisfies Record<StatusCategory, unknown>;

export function StatusIcon({ category, color }: { category: StatusCategory; color: string }) {
  const Icon = CATEGORY_ICONS[category];
  return <Icon size={16} aria-hidden className="shrink-0" style={{ color }} />;
}

const PRIORITY_ICONS = {
  low: ArrowDown,
  medium: Equal,
  high: ArrowUp,
  urgent: TriangleAlert,
} satisfies Record<Priority, unknown>;

export function PriorityIcon({ priority }: { priority: Priority }) {
  const Icon = PRIORITY_ICONS[priority];
  const label = `Prioridad ${PRIORITY_LABELS[priority].toLowerCase()}`;
  return (
    <span title={label} className={priority === 'urgent' ? 'text-danger' : 'text-muted'}>
      <Icon size={14} aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
}
