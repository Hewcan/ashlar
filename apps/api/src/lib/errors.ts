import type { Problem } from '@ashlar/shared';

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Partial<Problem> = {},
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new AppError(404, 'not_found', `${what} not found`);
export const conflict = (code: string, message: string, extra?: Partial<Problem>) =>
  new AppError(409, code, message, extra);
export const badRequest = (code: string, message: string) => new AppError(400, code, message);
export const unauthorized = () => new AppError(401, 'unauthorized', 'Authentication required');
export const forbidden = (message = 'Not allowed') => new AppError(403, 'forbidden', message);
