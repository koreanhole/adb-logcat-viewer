import { describe, expect, it, vi } from 'vitest';
import { LineSplitter, WebUsbAdbClient, formatWebUsbError } from '../src/core/webusb-client';

describe('LineSplitter', () => {
  it('buffers partial chunks and emits complete non-empty lines', () => {
    const splitter = new LineSplitter();
    expect(splitter.push('12-11 10:00:01.000  1  1 I Tag: hel')).toEqual([]);
    expect(splitter.push('lo\r\n12-11 10:00:02.000  1  1 D Tag: wor')).toEqual([
      '12-11 10:00:01.000  1  1 I Tag: hello'
    ]);
    expect(splitter.push('ld\n\n')).toEqual([
      '12-11 10:00:02.000  1  1 D Tag: world'
    ]);
    expect(splitter.flush()).toEqual([]);
  });

  it('flushes trailing partial line on stream end', () => {
    const splitter = new LineSplitter();
    expect(splitter.push('final-line-without-newline')).toEqual([]);
    expect(splitter.flush()).toEqual(['final-line-without-newline']);
  });
});

describe('formatWebUsbError', () => {
  it('explains adb kill-server when USB interface is busy', () => {
    const msg = formatWebUsbError(new Error('Unable to claim interface.'));
    expect(msg).toContain('adb kill-server');
    expect(msg).toContain('Connect USB');
  });

  it('returns empty string when user cancels device picker', () => {
    expect(formatWebUsbError(new Error('NotFoundError: No device selected.'))).toBe('');
  });

  it('preserves underlying detail and recovery hint on SecurityError', () => {
    const err = new Error('Access denied.');
    err.name = 'SecurityError';
    const msg = formatWebUsbError(err);
    expect(msg).toContain('USB access was denied');
    expect(msg).toContain('SecurityError: Access denied.');
    expect(msg).toContain('adb kill-server');
  });
});

describe('WebUsbAdbClient forceRelease', () => {
  it('closes adb and underlying USBDevice on forceRelease', async () => {
    const client = new WebUsbAdbClient();
    const adbClose = vi.fn().mockResolvedValue(undefined);
    const usbClose = vi.fn().mockResolvedValue(undefined);

    // Inject an active shared connection to verify cleanup path
    const connections = (client as unknown as {
      connections: Map<string, { adb: unknown; device: unknown; refCount: number }>;
    }).connections;

    connections.set('DEV1', {
      adb: { close: adbClose },
      device: {
        serial: 'DEV1',
        name: 'Pixel',
        raw: { raw: { opened: true, close: usbClose } }
      },
      refCount: 2
    });

    expect(client.hasActiveConnection('DEV1')).toBe(true);
    await client.forceRelease('DEV1');
    expect(client.hasActiveConnection('DEV1')).toBe(false);
    expect(adbClose).toHaveBeenCalledTimes(1);
    expect(usbClose).toHaveBeenCalledTimes(1);
  });

  it('closes and forgets saved USB devices on clearSavedDevices', async () => {
    const client = new WebUsbAdbClient();
    const raw1 = {
      opened: true,
      close: vi.fn(async () => {
        raw1.opened = false;
      }),
      forget: vi.fn().mockResolvedValue(undefined)
    };
    const forget2 = vi.fn().mockResolvedValue(undefined);

    (client as unknown as { manager: unknown }).manager = {
      getDevices: vi.fn().mockResolvedValue([
        { serial: 'S1', raw: raw1 },
        { serial: 'S2', raw: { opened: false, close: vi.fn(), forget: forget2 } }
      ])
    };

    const count = await client.clearSavedDevices();
    expect(count).toBe(2);
    expect(raw1.close).toHaveBeenCalledTimes(1);
    expect(raw1.forget).toHaveBeenCalledTimes(1);
    expect(forget2).toHaveBeenCalledTimes(1);
  });
});
