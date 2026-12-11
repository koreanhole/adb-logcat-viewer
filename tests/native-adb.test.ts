import { describe, expect, it } from 'vitest';
import { base64ToBytes, bytesToBase64 } from '../src/core/native-adb-client';
import { resolveAdbTarget } from '../native-host/host.mjs';

describe('native-adb base64 helpers', () => {
  it('round-trips binary payloads accurately', () => {
    const sample = new Uint8Array([0, 1, 2, 127, 128, 254, 255]);
    const b64 = bytesToBase64(sample);
    const decoded = base64ToBytes(b64);
    expect(Array.from(decoded)).toEqual(Array.from(sample));
  });
});

describe('resolveAdbTarget', () => {
  it('resolves from defaults, ADB_SERVER_SOCKET, and ADB_HOST/ADB_PORT', () => {
    expect(resolveAdbTarget({}, '/nonexistent/config.json')).toEqual({
      host: '127.0.0.1',
      port: 5037
    });
    expect(
      resolveAdbTarget({ ADB_SERVER_SOCKET: 'tcp:host.docker.internal:15037' }, '/nonexistent/config.json')
    ).toEqual({
      host: 'host.docker.internal',
      port: 15037
    });
    expect(
      resolveAdbTarget(
        {
          ADB_SERVER_SOCKET: 'tcp:10.0.0.2:6037',
          ADB_HOST: '192.168.1.5',
          ADB_PORT: '7037'
        },
        '/nonexistent/config.json'
      )
    ).toEqual({
      host: '192.168.1.5',
      port: 7037
    });
  });
});
