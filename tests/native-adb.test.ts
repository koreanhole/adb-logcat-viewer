import { describe, expect, it } from 'vitest';
import { base64ToBytes, bytesToBase64 } from '../src/core/native-adb-client';

describe('native-adb base64 helpers', () => {
  it('round-trips binary payloads accurately', () => {
    const sample = new Uint8Array([0, 1, 2, 127, 128, 254, 255]);
    const b64 = bytesToBase64(sample);
    const decoded = base64ToBytes(b64);
    expect(Array.from(decoded)).toEqual(Array.from(sample));
  });
});
