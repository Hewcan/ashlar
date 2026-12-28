import { describe, expect, it } from 'vitest';
import { formatAnswer, isAuthMessage, isQuotaMessage, parseOutput } from '../src/output.ts';

describe('output of each CLI', () => {
  const claude = { type: 'result', is_error: false, result: ' Hecho ', session_id: 's' };
  const agy = { status: 'SUCCESS', response: 'Hecho\n', conversation_id: 'c' };

  it.each([
    ['claude', claude, { answer: 'Hecho', sessionId: 's' }],
    ['claude', [{ type: 'system' }, claude], { answer: 'Hecho', sessionId: 's' }],
    ['antigravity', agy, { answer: 'Hecho', sessionId: 'c' }],
  ] as const)('%s: %o', (cli, json, expected) => {
    expect(parseOutput(cli, JSON.stringify(json))).toEqual(expected);
  });

  it('keeps as text what is not the expected JSON', () => {
    expect(parseOutput('hermes', '{"a":1}\n')).toEqual({ answer: '{"a":1}' });
    expect(parseOutput('claude', 'Error: x\n')).toEqual({ answer: 'Error: x' });
    expect(parseOutput('antigravity', '[]')).toEqual({ answer: '[]' });
  });

  it('tells apart the lack of quota', () => {
    const quota = (cli: 'claude' | 'antigravity', json: object) =>
      parseOutput(cli, JSON.stringify(json)).quota;
    const failed = { ...claude, is_error: true };
    expect(
      quota('claude', { ...failed, result: "You've hit your session limit · resets 3am" }),
    ).toBe(true);
    expect(quota('claude', { ...failed, result: 'Claude AI usage limit reached' })).toBe(true);
    expect(quota('claude', { ...failed, api_error_status: 429 })).toBe(true);
    expect(quota('claude', { ...failed, result: 'API Error: 500' })).toBe(false);
    // The task itself can be about limits.
    expect(quota('claude', { ...claude, result: 'usage limit reached' })).toBeUndefined();
    expect(quota('antigravity', { status: 'ERROR', error: 'RESOURCE_EXHAUSTED' })).toBe(true);
    expect(quota('antigravity', { status: 'ERROR', error: 'sin red' })).toBe(false);
  });

  it('tells apart the lack of a session', () => {
    const auth = (cli: 'claude' | 'antigravity', json: object) =>
      parseOutput(cli, JSON.stringify(json)).auth;
    const failed = { ...claude, is_error: true };
    expect(auth('claude', { ...failed, result: 'Login expired · Please run /login' })).toBe(true);
    expect(auth('claude', { ...failed, api_error_status: 401 })).toBe(true);
    expect(auth('claude', { ...failed, result: 'API Error: 500' })).toBe(false);
    expect(auth('claude', { ...claude, result: 'Not logged in' })).toBeUndefined();
    expect(auth('antigravity', { status: 'ERROR', error: 'UNAUTHENTICATED' })).toBe(true);
    expect(auth('antigravity', { status: 'ERROR', error: 'sin red' })).toBe(false);
  });

  it.each([
    [429, isQuotaMessage, '429 Too Many Requests'],
    [401, isAuthMessage, '401 Unauthorized'],
  ])('a %i of Antigravity only counts as an HTTP error', (code, matches, line) => {
    const errors = [`HTTP/1.1 ${code}`, `Error ${code}: x`, `{"code": ${code}}`, `status=${code}`];
    for (const text of [line, ...errors]) expect(matches('antigravity', text), text).toBe(true);
    const others = [`at main.go:${code}:7`, `pid ${code}`, `${code} passed`, `Error: a.ts:${code}`];
    for (const text of others) expect(matches('antigravity', text), text).toBe(false);
  });

  it('finds the errors of Antigravity, which may exit with 0', () => {
    const parse = (changes: object) =>
      parseOutput('antigravity', JSON.stringify({ ...agy, ...changes }));
    const denied_actions = [{ action: 'command', display_name: 'Bash' }];
    expect(parse({ response: '', denied_actions }).error).toContain('command');
    expect(parse({ denied_actions }).error).toBeUndefined();
    expect(parse({ status: 'ERROR', error: 'sin red' }).error).toContain('sin red');
  });
});

describe('comment', () => {
  it('names the CLI and is empty without an answer', () => {
    expect(formatAnswer('antigravity', 'Hola')).toBe('**Respuesta de Antigravity:**\n\nHola');
    expect(formatAnswer('claude', ' \n')).toBeNull();
  });

  it('cuts the middle of a long answer', () => {
    const text = formatAnswer('claude', `inicio${'x'.repeat(60_000)}¿pregunta?`)!;
    expect(text.length).toBeLessThan(21_000);
    expect(text).toContain('inicio');
    expect(text).toContain('[Texto recortado]');
    expect(text.endsWith('¿pregunta?')).toBe(true);
  });

  it('removes what the server or the reader cannot use', () => {
    expect(formatAnswer('hermes', '\u001b[31ma\u0000b\u001b[0m https://u:tok@x.com')).toBe(
      '**Respuesta de Hermes:**\n\nab https://***@x.com',
    );
  });
});
