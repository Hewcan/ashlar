import { eq, lt } from 'drizzle-orm';
import type { Config } from '../config.ts';
import type { Db } from '../db/client.ts';
import { admin, sessions } from '../db/schema.ts';
import { hashPassword, randomToken, sha256, verifyPassword } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';

export const SESSION_DAYS = 30;

/** Creates the administrator on first boot. Later changes to the variables are ignored. */
export async function ensureAdmin(db: Db, config: Config): Promise<void> {
  const [existing] = await db.select().from(admin).limit(1);
  if (existing) return;
  if (!config.ADMIN_PASSWORD) {
    throw new Error('ADMIN_PASSWORD (min. 12 characters) is required on first boot');
  }
  const passwordHash = await hashPassword(config.ADMIN_PASSWORD);
  await db
    .insert(admin)
    .values({ username: config.ADMIN_USERNAME, passwordHash })
    .onConflictDoNothing();
}

const invalid = () => new AppError(401, 'invalid_credentials', 'Invalid username or password');
let dummyHash: Promise<string> | undefined;

export async function login(
  db: Db,
  input: { username: string; password: string; ip?: string; userAgent?: string },
) {
  const [row] = await db.select().from(admin).limit(1);
  const known = row?.username === input.username;
  // Always verify something, so timing does not reveal whether the username exists.
  const hash = known ? row.passwordHash : await (dummyHash ??= hashPassword(randomToken()));
  if (!(await verifyPassword(input.password, hash)) || !known) throw invalid();

  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.insert(sessions).values({
    tokenHash: sha256(token),
    expiresAt,
    ip: input.ip,
    userAgent: input.userAgent?.slice(0, 300),
  });
  return { token, expiresAt, username: row.username };
}

export async function findSession(db: Db, token: string) {
  const [session] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.tokenHash, sha256(token)));
  if (!session || session.expiresAt < new Date()) return undefined;
  const [row] = await db.select({ username: admin.username }).from(admin).limit(1);
  return row;
}

export async function logout(db: Db, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
}

export async function setPassword(db: Db, password: string): Promise<void> {
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    await tx.update(admin).set({ passwordHash, updatedAt: new Date() });
    await tx.delete(sessions);
  });
}

export async function changePassword(db: Db, current: string, next: string): Promise<void> {
  const [row] = await db.select().from(admin).limit(1);
  if (!row || !(await verifyPassword(current, row.passwordHash))) throw invalid();
  await setPassword(db, next);
}
