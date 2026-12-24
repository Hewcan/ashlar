import pg from 'pg';

/** Name of the unique constraint that was violated, or undefined for any other error. */
export function uniqueViolation(error: unknown): string | undefined {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  return cause instanceof pg.DatabaseError && cause.code === '23505' ? cause.constraint : undefined;
}
