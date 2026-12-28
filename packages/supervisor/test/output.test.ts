import { describe, expect, it } from 'vitest';
import { formatAnswer, parseOutput } from '../src/output.ts';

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
