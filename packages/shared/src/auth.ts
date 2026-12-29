import { z } from 'zod';
import { LANGUAGE_CODES } from './i18n/index.ts';

export const loginSchema = z.object({
  username: z.string().min(1).max(100),
  password: z.string().min(1).max(200),
});

export const languageSchema = z.object({
  language: z.enum(LANGUAGE_CODES).describe('Language of the interface and the notifications'),
});
export const sessionSchema = z
  .object({ username: z.string(), ...languageSchema.shape })
  .meta({ id: 'Session' });
export type Session = z.infer<typeof sessionSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(12).max(200),
});
