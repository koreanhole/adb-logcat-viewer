import { describe, expect, it } from 'vitest';
import { isValidSerial, parseAdbDevicesOutput } from '../bridge/server.mjs';

describe('isValidSerial', () => {
  it('accepts emulator, USB, and TCP/IP serials', () => {
    expect(isValidSerial('emulator-5554')).toBe(true);
    expect(isValidSerial('R3CT100ABCD')).toBe(true);
    expect(isValidSerial('192.168.1.42:5555')).toBe(true);
  });

  it('rejects empty or shell-injection serials', () => {
    expect(isValidSerial('')).toBe(false);
    expect(isValidSerial('emulator-5554; rm -rf /')).toBe(false);
    expect(isValidSerial('abc$(whoami)')).toBe(false);
  });
});

describe('parseAdbDevicesOutput', () => {
  it('parses adb devices -l output cleanly', () => {
    const raw = [
      'List of devices attached',
      'emulator-5554          device product:sdk_gphone64_arm64 model:sdk_gphone64_arm64 device:emu64a transport_id:1',
      '192.168.0.10:5555      offline',
      ''
    ].join('\n');

    expect(parseAdbDevicesOutput(raw)).toEqual([
      {
        serial: 'emulator-5554',
        state: 'device',
        model: 'sdk_gphone64_arm64',
        product: 'sdk_gphone64_arm64',
        device: 'emu64a'
      },
      {
        serial: '192.168.0.10:5555',
        state: 'offline',
        model: '',
        product: '',
        device: ''
      }
    ]);
  });
});
