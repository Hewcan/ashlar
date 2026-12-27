import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, expect, it } from 'vitest';
import { createTestDb } from './db.ts';

const FOLDER = fileURLToPath(new URL('../drizzle', import.meta.url));
const { db, drop } = await createTestDb('template0');
const partial = await mkdtemp(join(tmpdir(), 'ashlar-migrations-'));

afterAll(async () => {
  await drop();
  await rm(partial, { recursive: true });
});

/** Applies the migrations before number `end`, as an older release would have done. */
async function migrateBefore(end: number) {
  await cp(FOLDER, partial, { recursive: true });
  const path = join(partial, 'meta/_journal.json');
  const journal = JSON.parse(await readFile(path, 'utf8'));
  journal.entries = journal.entries.slice(0, end);
  await writeFile(path, JSON.stringify(journal));
  await migrate(db, { migrationsFolder: partial });
}

it('adds the blocked status to existing boards', async () => {
  await migrateBefore(6);
  await db.execute(sql`
    insert into boards (key, name, default_branch, branch_template, timezone)
    select key, key, 'main', '{key}', 'UTC' from (values ('OLD'), ('OWN')) k (key)`);
  await db.execute(sql`
    insert into statuses (board_id, name, category, color, position)
    select b.id, s.name, s.category::status_category, '#000000', s.position
    from boards b join (values
      ('OLD', 'Backlog', 'backlog', 0), ('OLD', 'Por hacer', 'todo', 1),
      ('OLD', 'Listo', 'todo', 2), ('OLD', 'Finalizado', 'done', 3),
      ('OWN', 'Por hacer', 'todo', 0), ('OWN', 'BLOQUEADO', 'in_progress', 1)
    ) s (key, name, category, position) on s.key = b.key`);

  await migrate(db, { migrationsFolder: FOLDER });

  const { rows } = await db.execute(sql`
    select b.key, s.name, s.category, s.position
    from statuses s join boards b on b.id = s.board_id order by b.key, s.position`);
  expect(rows.map((row) => Object.values(row).join(' '))).toEqual([
    'OLD Backlog backlog 0',
    'OLD Bloqueado blocked 1',
    'OLD Por hacer todo 2',
    'OLD Listo todo 3',
    'OLD Finalizado done 4',
    'OWN Por hacer todo 0',
    'OWN BLOQUEADO in_progress 1',
  ]);
});
