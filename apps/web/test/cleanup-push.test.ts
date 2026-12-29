import { expect, it } from 'vitest';
import { base64UrlToBytes, sameKey } from '../src/lib/push.ts';
import { changeText } from '../src/lib/text.ts';

it('decodes the unpadded base64url server key', () => {
  expect([...base64UrlToBytes('-_8B')]).toEqual([251, 255, 1]);
  expect([...base64UrlToBytes('AQI')]).toEqual([1, 2]);
  expect(sameKey(new Uint8Array([1, 2]).buffer, 'AQI')).toBe(true);
  expect(sameKey(new Uint8Array([1, 3]).buffer, 'AQI')).toBe(false);
  expect(sameKey(null, 'AQI')).toBe(false);
});

it('has a text for every cleanup result', () => {
  expect(changeText({ field: 'remoteBranch', from: null, to: 'not_found' })).toBe(
    'Remote branch: Did not exist',
  );
});

it('describes comment and status category changes in the history', () => {
  expect(changeText({ field: 'comment', from: null, to: 'edited' })).toBe('Comment edited');
  expect(changeText({ field: 'comment', from: null, to: 'deleted' })).toBe('Comment deleted');
  expect(changeText({ field: 'statusCategory', from: 'review', to: 'done' })).toMatch(
    /^Status category: .+ → .+$/,
  );
});
