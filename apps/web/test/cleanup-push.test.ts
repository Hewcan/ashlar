import { CLEANUP_ACTIONS, cleanupItemSchema } from '@ashlar/shared';
import { expect, it } from 'vitest';
import { ACTION_LABELS, REASON_LABELS } from '../src/lib/cleanup.ts';
import { base64UrlToBytes, sameKey } from '../src/lib/push.ts';
import { changeText } from '../src/lib/text.ts';

it('decodes the unpadded base64url server key', () => {
  expect([...base64UrlToBytes('-_8B')]).toEqual([251, 255, 1]);
  expect([...base64UrlToBytes('AQI')]).toEqual([1, 2]);
  expect(sameKey(new Uint8Array([1, 2]).buffer, 'AQI')).toBe(true);
  expect(sameKey(new Uint8Array([1, 3]).buffer, 'AQI')).toBe(false);
  expect(sameKey(null, 'AQI')).toBe(false);
});

it('has a Spanish text for every cleanup action, reason and result', () => {
  expect(Object.keys(ACTION_LABELS)).toEqual([...CLEANUP_ACTIONS]);
  expect(Object.keys(REASON_LABELS)).toEqual(cleanupItemSchema.shape.reason.options);
  expect(changeText({ field: 'remoteBranch', from: null, to: 'not_found' })).toBe(
    'Rama remota: No existía',
  );
});
