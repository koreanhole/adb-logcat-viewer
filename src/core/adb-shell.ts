import type { Adb } from '@yume-chan/adb';
import type { ReadableStream, ReadableStreamDefaultReader } from '@yume-chan/stream-extra';

export type NormalizedTerminalInput =
  | { kind: 'empty' }
  | { kind: 'clear' }
  | { kind: 'help' }
  | { kind: 'shell'; command: string }
  | { kind: 'error'; message: string };

export interface ShellCommandHandlers {
  onStdout: (text: string) => void;
  onStderr?: (text: string) => void;
}

export interface RunningShellCommand {
  kill: () => Promise<void>;
  done: Promise<number | null>;
}

const HOST_ADB_ERROR =
  'Host adb commands (e.g. push/install) are not supported here. Run device shell commands directly (e.g. getprop, pm list packages, dumpsys).';

/**
 * Normalizes user input entered in the ADB Shell terminal.
 */
export function normalizeAdbTerminalInput(raw: string): NormalizedTerminalInput {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { kind: 'empty' };
  }

  const lower = trimmed.toLowerCase();
  if (lower === 'clear' || lower === 'cls') {
    return { kind: 'clear' };
  }
  if (lower === 'help') {
    return { kind: 'help' };
  }

  if (lower === 'adb' || lower.startsWith('adb ')) {
    const rest = trimmed.slice(3).trim();
    const restLower = rest.toLowerCase();
    if (restLower === 'shell') {
      return {
        kind: 'error',
        message: 'Enter a shell command after "adb shell", e.g. "getprop ro.product.model".'
      };
    }
    if (restLower.startsWith('shell ')) {
      const cmd = rest.slice(5).trim();
      return cmd
        ? { kind: 'shell', command: cmd }
        : {
            kind: 'error',
            message: 'Enter a shell command after "adb shell", e.g. "getprop ro.product.model".'
          };
    }
    if (restLower === 'reboot' || restLower.startsWith('reboot ')) {
      return { kind: 'shell', command: rest };
    }
    return { kind: 'error', message: HOST_ADB_ERROR };
  }

  return { kind: 'shell', command: trimmed };
}

async function pumpTextStream(
  stream: ReadableStream<Uint8Array>,
  onText: (text: string) => void,
  readers: Set<ReadableStreamDefaultReader<Uint8Array>>,
  isKilled: () => boolean
): Promise<void> {
  const decoder = new TextDecoder();
  const reader = stream.getReader();
  readers.add(reader);
  try {
    while (!isKilled()) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        const text = decoder.decode(value, { stream: true });
        if (text) onText(text);
      }
    }
    const tail = decoder.decode();
    if (tail && !isKilled()) {
      onText(tail);
    }
  } catch (err) {
    if (!isKilled()) {
      throw err;
    }
  } finally {
    readers.delete(reader);
    try {
      reader.releaseLock();
    } catch {
      // Ignore release errors
    }
  }
}

/**
 * Runs a shell command on an Adb instance, preferring shellProtocol (separate
 * stdout/stderr + exit code) and falling back to noneProtocol.
 */
export async function runAdbShellCommand(
  adb: Adb,
  command: string,
  handlers: ShellCommandHandlers
): Promise<RunningShellCommand> {
  const readers = new Set<ReadableStreamDefaultReader<Uint8Array>>();
  let killed = false;

  const shellProtocol = adb.subprocess.shellProtocol;
  if (shellProtocol?.isSupported) {
    const proc = await shellProtocol.spawn(command);
    const stderrHandler = handlers.onStderr ?? handlers.onStdout;

    const done = Promise.all([
      pumpTextStream(proc.stdout, handlers.onStdout, readers, () => killed),
      pumpTextStream(proc.stderr, stderrHandler, readers, () => killed),
      proc.exited.catch(() => -1)
    ]).then(([, , code]) => (killed ? null : code));

    return {
      done,
      kill: async () => {
        if (killed) return;
        killed = true;
        for (const reader of Array.from(readers)) {
          await reader.cancel().catch(() => {});
        }
        await Promise.resolve(proc.kill()).catch(() => {});
      }
    };
  }

  const proc = await adb.subprocess.noneProtocol.spawn(command);
  const done = Promise.all([
    pumpTextStream(proc.output, handlers.onStdout, readers, () => killed),
    proc.exited.catch(() => undefined)
  ]).then(() => null);

  return {
    done,
    kill: async () => {
      if (killed) return;
      killed = true;
      for (const reader of Array.from(readers)) {
        await reader.cancel().catch(() => {});
      }
      await Promise.resolve(proc.kill()).catch(() => {});
    }
  };
}
