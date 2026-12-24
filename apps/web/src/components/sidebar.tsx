import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import {
  GitBranch,
  Inbox,
  LayoutGrid,
  List,
  Plus,
  Settings,
  SlidersHorizontal,
  SquareKanban,
  Timer,
  Webhook,
} from 'lucide-react';
import { boardsQuery } from '../lib/queries.ts';

// New board views only need an entry here.
const BOARD_TABS = [
  { to: '/b/$key', label: 'Tablero', icon: SquareKanban },
  { to: '/b/$key/lista', label: 'Lista', icon: List },
  { to: '/b/$key/backlog', label: 'Backlog', icon: Inbox },
  { to: '/b/$key/sprint', label: 'Sprint', icon: Timer },
  { to: '/b/$key/ramas', label: 'Ramas', icon: GitBranch },
  { to: '/b/$key/webhooks', label: 'Webhooks', icon: Webhook },
  { to: '/b/$key/ajustes', label: 'Ajustes', icon: Settings },
] as const;

// Global pages, such as application settings, go here.
const GLOBAL_LINKS = [
  { to: '/', label: 'Todos los tableros', icon: LayoutGrid },
  { to: '/ajustes', label: 'Ajustes generales', icon: SlidersHorizontal },
] as const;

const linkClass =
  'flex min-h-9 items-center gap-2 rounded-lg px-2 text-muted hover:bg-border/40 hover:text-text';
const activeProps = { className: 'bg-border/50 !text-text font-medium' };

export function Sidebar({
  onNavigate,
  onNewBoard,
}: {
  onNavigate?: () => void;
  onNewBoard: () => void;
}) {
  const boards = useQuery(boardsQuery);
  const { key: current } = useParams({ strict: false });
  return (
    <nav aria-label="Principal" className="space-y-4">
      <ul>
        {GLOBAL_LINKS.map(({ to, label, icon: Icon }) => (
          <li key={to}>
            <Link
              to={to}
              onClick={onNavigate}
              className={linkClass}
              activeProps={activeProps}
              activeOptions={{ exact: true, includeSearch: false }}
            >
              <Icon size={16} aria-hidden /> {label}
            </Link>
          </li>
        ))}
      </ul>
      <ul className="space-y-0.5">
        {boards.data
          ?.filter((board) => !board.archived || board.key === current)
          .map((board) => (
            <li key={board.id}>
              <Link
                to="/b/$key"
                params={{ key: board.key }}
                onClick={onNavigate}
                className={`${linkClass} ${board.key === current ? '!text-text font-medium' : ''}`}
              >
                <span className="w-12 shrink-0 truncate text-xs">{board.key}</span>
                <span className="truncate">{board.name}</span>
              </Link>
              {board.key === current && (
                <ul className="ml-4 border-l border-border pl-2">
                  {BOARD_TABS.map(({ to, label, icon: Icon }) => (
                    <li key={to}>
                      <Link
                        to={to}
                        params={{ key: board.key }}
                        onClick={onNavigate}
                        className={linkClass}
                        activeProps={activeProps}
                        activeOptions={{ exact: true, includeSearch: false }}
                      >
                        <Icon size={16} aria-hidden /> {label}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
      </ul>
      <button type="button" onClick={onNewBoard} className={`${linkClass} w-full`}>
        <Plus size={16} aria-hidden /> Nuevo tablero
      </button>
    </nav>
  );
}
