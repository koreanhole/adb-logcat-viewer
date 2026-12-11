import { describe, expect, it, vi } from 'vitest';
import type { Adb } from '@yume-chan/adb';
import { ReadableStream } from '@yume-chan/stream-extra';
import { normalizeAdbTerminalInput, runAdbShellCommand } from '../src/core/adb-shell';

function streamFromChunks(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    }
  });
}

describe('normalizeAdbTerminalInput', () => {
  it('handles empty, clear, cls, and help commands', () => {
    expect(normalizeAdbTerminalInput('   ')).toEqual({ kind: 'empty' });
    expect(normalizeAdbTerminalInput('clear')).toEqual({ kind: 'clear' });
    expect(normalizeAdbTerminalInput('CLS')).toEqual({ kind: 'clear' });
    expect(normalizeAdbTerminalInput('help')).toEqual({ kind: 'help' });
  });

  it('strips "adb shell" prefix and allows "adb reboot"', () => {
    expect(normalizeAdbTerminalInput('adb shell getprop ro.product.model')).toEqual({
      kind: 'shell',
      command: 'getprop ro.product.model'
    });
    expect(normalizeAdbTerminalInput('ADB SHELL')).toEqual({
      kind: 'error',
      message: 'Enter a shell command after "adb shell", e.g. "getprop ro.product.model".'
    });
    expect(normalizeAdbTerminalInput('adb reboot')).toEqual({
      kind: 'shell',
      command: 'reboot'
    });
  });

  it('rejects host-only adb commands and passes through direct shell commands', () => {
    const pushResult = normalizeAdbTerminalInput('adb push foo.txt /sdcard/');
    expect(pushResult.kind).toBe('error');

    expect(normalizeAdbTerminalInput('pm list packages -3 | sort')).toEqual({
      kind: 'shell',
      command: 'pm list packages -3 | sort'
    });
  });
});

describe('runAdbShellCommand', () => {
  it('streams stdout, stderr, and exit code when shellProtocol is supported', async () => {
    const spawn = vi.fn().mockResolvedValue({
      stdout: streamFromChunks(['Pixel 8\n']),
      stderr: streamFromChunks(['warn: test\n']),
      exited: Promise.resolve(0),
      kill: vi.fn()
    });

    const mockAdb = {
      subprocess: {
        shellProtocol: { isSupported: true, spawn },
        noneProtocol: { spawn: vi.fn() }
      }
    } as unknown as Adb;

    const stdout: string[] = [];
    const stderr: string[] = [];
    const running = await runAdbShellCommand(mockAdb, 'getprop ro.product.model', {
      onStdout: (t) => stdout.push(t),
      onStderr: (t) => stderr.push(t)
    });

    const code = await running.done;
    expect(spawn).toHaveBeenCalledWith('getprop ro.product.model');
    expect(stdout.join('')).toBe('Pixel 8\n');
    expect(stderr.join('')).toBe('warn: test\n');
    expect(code).toBe(0);
  });

  it('falls back to noneProtocol and supports kill()', async () => {
    const kill = vi.fn();
    let releaseExit!: () => void;
    const exited = new Promise<void>((resolve) => {
      releaseExit = resolve;
    });

    const spawn = vi.fn().mockResolvedValue({
      output: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('hello '));
        }
      }),
      exited,
      kill
    });

    const mockAdb = {
      subprocess: {
        shellProtocol: { isSupported: false },
        noneProtocol: { spawn }
      }
    } as unknown as Adb;

    const stdout: string[] = [];
    const running = await runAdbShellCommand(mockAdb, 'logcat', {
      onStdout: (t) => stdout.push(t)
    });

    await running.kill();
    releaseExit();
    const code = await running.done;
    expect(kill).toHaveBeenCalledTimes(1);
    expect(code).toBeNull();
  });
});
