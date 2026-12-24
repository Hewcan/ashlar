import {
  boardCreateSchema,
  taskCreateSchema,
  type BoardCreate,
  type TaskCreate,
} from '@ashlar/shared';
import type { Principal } from '../lib/access.ts';
import { createBoard, listBoards } from '../services/boards.ts';
import { addComment, createTask, updateTask } from '../services/tasks.ts';
import { createDb } from './client.ts';

// Example data for trying the app. It only runs on a database without boards.
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const { db, pool } = createDb(url, 2);
const principal: Principal = {
  actor: { type: 'system', name: 'Datos de ejemplo' },
  allBoards: 'admin',
  boards: new Map(),
};

const exampleBoards: BoardCreate[] = [
  {
    key: 'WEB',
    name: 'Sitio web',
    description: 'Página pública y panel de clientes',
    agent: 'claude-code',
    repoPath: '/srv/repos/web',
    remoteUrl: 'git@example.com:demo/web.git',
  },
  {
    key: 'VID',
    name: 'Flujos de vídeo',
    agent: 'hermes',
    repoPath: '/srv/repos/video',
    remoteUrl: 'git@example.com:demo/video.git',
  },
  { key: 'CASA', name: 'Casa', description: 'Tareas personales sin agente' },
];

const exampleTasks: TaskCreate[] = [
  { board: 'WEB', title: 'Rediseñar la página de precios', labels: ['Diseño'], estimate: 5 },
  {
    board: 'WEB',
    title: 'Medir el tiempo de carga en móvil',
    priority: 'low',
    labels: ['Rendimiento'],
  },
  {
    board: 'WEB',
    title: 'Añadir búsqueda al catálogo',
    status: 'Por hacer',
    priority: 'high',
    labels: ['Frontend'],
    assignee: 'claude-code',
    estimate: 3,
    description:
      '## Objetivo\n\nBuscar por nombre y referencia.\n\n- [ ] API\n- [ ] Interfaz\n- [ ] Tests',
  },
  {
    board: 'WEB',
    title: 'Actualizar dependencias',
    status: 'Por hacer',
    labels: ['Mantenimiento'],
  },
  {
    board: 'WEB',
    title: 'Corregir el envío del formulario de contacto',
    status: 'En curso',
    priority: 'urgent',
    labels: ['Error'],
    assignee: 'claude-code',
    estimate: 1,
  },
  {
    board: 'WEB',
    title: 'Exportar pedidos a CSV',
    status: 'Por revisar',
    labels: ['Backend'],
    assignee: 'antigravity',
    estimate: 2,
  },
  { board: 'WEB', title: 'Configurar copias de seguridad', status: 'Finalizado', assignee: 'user' },
  { board: 'VID', title: 'Generar subtítulos automáticos', status: 'En curso', assignee: 'hermes' },
  { board: 'VID', title: 'Normalizar el volumen', status: 'Por hacer', priority: 'low' },
  { board: 'CASA', title: 'Renovar el seguro', status: 'Por hacer', assignee: 'user' },
];

if ((await listBoards(db, principal)).length > 0) {
  console.log('The database already has boards: nothing to do');
} else {
  for (const board of exampleBoards)
    await createBoard(db, principal, boardCreateSchema.parse(board));
  for (const input of exampleTasks) {
    const task = await createTask(db, principal, taskCreateSchema.parse(input));
    if (task.status.category === 'review') {
      await updateTask(db, principal, task.key, {
        branch: task.suggestedBranch,
        prUrl: 'https://example.com/demo/web/pull/7',
      });
      await addComment(
        db,
        principal,
        task.key,
        'Listo para revisar. Incluye `UTF-8` con BOM para Excel.',
      );
    }
  }
  console.log(`Created ${exampleBoards.length} boards and ${exampleTasks.length} tasks`);
}
await pool.end();
