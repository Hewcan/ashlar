import { expect, it } from 'vitest';
import { forbiddenReason, isForbidden } from '../src/forbidden.ts';

it.each([
  '.env',
  'apps/api/.env',
  '.env.local',
  '.ENV',
  'prod.env',
  'certs/server.key',
  'ca.pem',
  '.ssh/config',
  'id_ed25519',
  'config/credentials.json',
  'secrets.yml',
  'service-account-prod.json',
  '.npmrc',
  '.claude/settings.json',
  'apps/web/.claude/agents/x.md',
  '.mcp.json',
])('forbids %s', (path) => expect(isForbidden(path)).toBe(true));

it.each([
  '.env.example',
  'apps/api/.env.example',
  'src/env.ts',
  'src/environment.ts',
  'id_ed25519.pub',
  'src/secrets/index.ts',
  'src/credentials.ts',
  'src/keyboard.key.ts',
  'docs/claude/x.md',
  'mcp.json',
])('allows %s', (path) => expect(isForbidden(path)).toBe(false));

it('lists names that cannot break the comment', () => {
  expect(forbiddenReason(['a.ts'])).toBeNull();
  expect(forbiddenReason(['x`\r/.env', 'x`\r/.env'])!.match(/^- .*/gm)).toEqual(['- `x??/.env`']);
  const many = Array.from({ length: 25 }, (_, index) => `${index}.pem`);
  expect(forbiddenReason(many)).toContain('y 5 más');
});
