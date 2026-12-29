import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import {
  GitBranch,
  Inbox,
  LayoutGrid,
  List,
  ListChecks,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  SquareKanban,
  Timer,
  Webhook,
} from 'lucide-react';
import { t } from '../lib/i18n.ts';
import { boardsQuery } from '../lib/queries.ts';

// New board views only need an entry here.
const BOARD_TABS = [
  { to: '/b/$key', label: 'board', icon: SquareKanban },
  { to: '/b/$key/lista', label: 'list', icon: List },
  { to: '/b/$key/backlog', label: 'backlog', icon: Inbox },
  { to: '/b/$key/sprint', label: 'sprint', icon: Timer },
  { to: '/b/$key/ramas', label: 'branches', icon: GitBranch },
  { to: '/b/$key/webhooks', label: 'webhooks', icon: Webhook },
  { to: '/b/$key/ajustes', label: 'settings', icon: Settings },
] as const;

// Global pages, such as application settings, go here.
const GLOBAL_LINKS = [
  { to: '/', label: 'allBoards', icon: LayoutGrid },
  { to: '/buscar', label: 'search', icon: Search },
  { to: '/pendientes', label: 'inbox', icon: ListChecks },
  { to: '/ajustes', label: 'settings', icon: SlidersHorizontal },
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
    <nav aria-label={t.shell.main} className="space-y-4">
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
              <Icon size={16} aria-hidden /> {t.shell[label]}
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
                        <Icon size={16} aria-hidden /> {t.tabs[label]}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
      </ul>
      <button type="button" onClick={onNewBoard} className={`${linkClass} w-full`}>
        <Plus size={16} aria-hidden /> {t.boards.new}
      </button>
    </nav>
  );
}
