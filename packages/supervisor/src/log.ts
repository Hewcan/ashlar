export type Level = 'info' | 'warn' | 'error';
export type Log = (level: Level, event: string, fields?: Record<string, unknown>) => void;

/** Removes credentials embedded in URLs, which git repeats in its error messages. */
export const redact = (text: string) => text.replace(/(\w+:\/\/)[^/\s@]+@/g, '$1***@');

export const messageOf = (error: unknown) =>
  redact(error instanceof Error ? error.message : String(error));

/** One JSON object per line. journald adds the date and the unit. */
export const consoleLog: Log = (level, event, fields = {}) => {
  console.log(JSON.stringify({ level, event, ...fields }));
};
