import { describe, expect, it } from 'vitest';
import { LineSplitter, formatWebUsbError } from '../src/core/webusb-client';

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

  it('preserves underlying detail on SecurityError', () => {
    const err = new Error('Access denied.');
    err.name = 'SecurityError';
    const msg = formatWebUsbError(err);
    expect(msg).toContain('USB access was denied');
    expect(msg).toContain('SecurityError: Access denied.');
  });
});
