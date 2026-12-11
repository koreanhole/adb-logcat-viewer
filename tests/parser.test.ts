import { describe, expect, it } from 'vitest';
import { parseLogLine, parseLogText } from '../src/core/parser';

describe('parseLogLine', () => {
  it('parses standard threadtime format', () => {
    const line = '12-11 10:00:19.123  1234  5678 E AuthService: Token expired';
    const entry = parseLogLine(line, 1);
    expect(entry).toEqual({
      id: 1,
      timestamp: '12-11 10:00:19.123',
      pid: '1234',
      tid: '5678',
      level: 'E',
      tag: 'AuthService',
      message: 'Token expired',
      raw: line
    });
  });

  it('parses threadtime format with year prefix and maps A to F', () => {
    const line = '2026-12-11 10:00:19.123456 999 1001 A CrashHandler: Fatal exception';
    const entry = parseLogLine(line, 2);
    expect(entry?.level).toBe('F');
    expect(entry?.tag).toBe('CrashHandler');
    expect(entry?.timestamp).toBe('2026-12-11 10:00:19.123456');
  });

  it('parses brief and time formats', () => {
    const timeEntry = parseLogLine('12-11 10:00:19.123 W/NetworkClient( 42): Socket timeout', 1);
    expect(timeEntry?.level).toBe('W');
    expect(timeEntry?.tag).toBe('NetworkClient');
    expect(timeEntry?.pid).toBe('42');

    const briefEntry = parseLogLine('D/ActivityManager(  88): Start proc', 2);
    expect(briefEntry?.level).toBe('D');
    expect(briefEntry?.tag).toBe('ActivityManager');
    expect(briefEntry?.pid).toBe('88');
  });

  it('attaches stack trace continuation lines to previous entry metadata', () => {
    const text = [
      '12-11 10:00:19.123  1234  5678 E AndroidRuntime: FATAL EXCEPTION: main',
      '\tat com.example.App.onCreate(App.kt:42)',
      '--------- beginning of main'
    ].join('\n');

    const entries = parseLogText(text);
    expect(entries).toHaveLength(3);
    expect(entries[1].isContinuation).toBe(true);
    expect(entries[1].level).toBe('E');
    expect(entries[1].tag).toBe('AndroidRuntime');
    expect(entries[2].tag).toBe('logcat');
  });

  it('skips blank lines', () => {
    expect(parseLogLine('   ', 1)).toBeNull();
  });
});
