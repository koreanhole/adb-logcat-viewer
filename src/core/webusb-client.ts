import { Adb, AdbDaemonTransport } from '@yume-chan/adb';
import AdbWebCredentialStore from '@yume-chan/adb-credential-web';
import {
  AdbDaemonWebUsbDevice,
  AdbDaemonWebUsbDeviceManager
} from '@yume-chan/adb-daemon-webusb';
import {
  runAdbShellCommand,
  type RunningShellCommand,
  type ShellCommandHandlers
} from './adb-shell';

export interface WebUsbDeviceInfo {
  serial: string;
  name: string;
  raw: AdbDaemonWebUsbDevice;
}

export interface WebUsbStreamHandlers {
  onAuthPrompt?: () => void;
  onOpen?: () => void;
  onLines: (lines: string[]) => void;
  onError?: (message: string) => void;
  onExit?: () => void;
}

/**
 * Buffers streamed UTF-8 text chunks and emits complete non-empty lines.
 */
export class LineSplitter {
  private remainder = '';

  push(chunk: string): string[] {
    if (!chunk) return [];
    const text = this.remainder + chunk;
    const parts = text.split(/\r?\n/);
    this.remainder = parts.pop() ?? '';
    return parts.filter((line) => line.length > 0);
  }

  flush(): string[] {
    if (!this.remainder) return [];
    const last = this.remainder;
    this.remainder = '';
    return last.length > 0 ? [last] : [];
  }
}

export function formatWebUsbError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? 'Unknown WebUSB error');
  const lower = msg.toLowerCase();

  if (lower.includes('notfounderror') || lower.includes('no device selected')) {
    return '';
  }
  if (
    lower.includes('unable to claim interface') ||
    lower.includes('devicebusy') ||
    lower.includes('already in use') ||
    lower.includes('networkerror')
  ) {
    return 'USB interface is busy (another adb server is holding it). Run "adb kill-server" once and click Connect USB again.';
  }
  if (lower.includes('unauthorized') || lower.includes('authentication')) {
    return 'USB debugging authorization was rejected or timed out. Accept the RSA prompt on your Android device.';
  }
  if (lower.includes('access denied') || lower.includes('securityerror')) {
    const detail = err instanceof Error && err.name ? `${err.name}: ${msg}` : msg;
    return `USB access was denied by the browser or OS (${detail}). If another app or adb server holds the device, run "adb kill-server" (or use Native ADB) and retry.`;
  }
  return msg;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([
    promise,
    sleep(ms).then(() => undefined)
  ]);
}

function isTransientBusyError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return (
    msg.includes('access denied') ||
    msg.includes('securityerror') ||
    msg.includes('unable to claim interface') ||
    msg.includes('devicebusy') ||
    msg.includes('already in use') ||
    msg.includes('networkerror')
  );
}

function toDeviceInfo(dev: AdbDaemonWebUsbDevice): WebUsbDeviceInfo {
  const label = dev.name ? `${dev.name} (${dev.serial})` : dev.serial;
  return {
    serial: dev.serial,
    name: label,
    raw: dev
  };
}

interface SharedConnection {
  adb: Adb;
  device: WebUsbDeviceInfo;
  refCount: number;
}

export class WebUsbAdbClient {
  private readonly manager = AdbDaemonWebUsbDeviceManager.BROWSER;
  private readonly credentialStore = new AdbWebCredentialStore('ADB Logcat Viewer');
  private readonly connections = new Map<string, SharedConnection>();
  private readonly pendingConnects = new Map<string, Promise<Adb>>();

  isSupported(): boolean {
    return Boolean(this.manager);
  }

  async listAuthorizedDevices(): Promise<WebUsbDeviceInfo[]> {
    if (!this.manager) return [];
    const devices = await this.manager.getDevices();
    return devices.map(toDeviceInfo);
  }

  async requestDevice(): Promise<WebUsbDeviceInfo | null> {
    if (!this.manager) {
      throw new Error('WebUSB is not supported in this browser.');
    }
    const dev = await this.manager.requestDevice();
    return dev ? toDeviceInfo(dev) : null;
  }

  async acquireAdb(device: WebUsbDeviceInfo, onAuthPrompt?: () => void): Promise<Adb> {
    const existing = this.connections.get(device.serial);
    if (existing) {
      existing.refCount += 1;
      return existing.adb;
    }

    let pending = this.pendingConnects.get(device.serial);
    if (!pending) {
      pending = (async () => {
        onAuthPrompt?.();
        const backoffs = [0, 250, 500];
        let lastErr: unknown;

        for (let attempt = 0; attempt < backoffs.length; attempt++) {
          if (backoffs[attempt] > 0) {
            await sleep(backoffs[attempt]);
          }
          if (device.raw.raw.opened) {
            await device.raw.raw.close().catch(() => {});
            await sleep(150);
          }

          let connection: Awaited<ReturnType<AdbDaemonWebUsbDevice['connect']>> | null = null;
          try {
            connection = await device.raw.connect();
            const transport = await AdbDaemonTransport.authenticate({
              serial: device.serial,
              connection,
              credentialStore: this.credentialStore
            });
            const adb = new Adb(transport);
            void transport.disconnected.then(
              () => {
                const current = this.connections.get(device.serial);
                if (current?.adb === adb) {
                  this.connections.delete(device.serial);
                }
              },
              () => {
                const current = this.connections.get(device.serial);
                if (current?.adb === adb) {
                  this.connections.delete(device.serial);
                }
              }
            );
            return adb;
          } catch (err) {
            lastErr = err;
            if (connection) {
              await connection.writable.close().catch(() => {});
            }
            if (device.raw.raw.opened) {
              await device.raw.raw.close().catch(() => {});
            }
            if (!isTransientBusyError(err) || attempt === backoffs.length - 1) {
              throw err;
            }
          }
        }
        throw lastErr;
      })();
      this.pendingConnects.set(device.serial, pending);
    }

    try {
      const adb = await pending;
      const entry = this.connections.get(device.serial);
      if (entry) {
        entry.refCount += 1;
      } else {
        this.connections.set(device.serial, { adb, device, refCount: 1 });
      }
      return adb;
    } finally {
      this.pendingConnects.delete(device.serial);
    }
  }

  hasActiveConnection(serial?: string): boolean {
    if (serial && serial !== '*') {
      return this.connections.has(serial) || this.pendingConnects.has(serial);
    }
    return this.connections.size > 0 || this.pendingConnects.size > 0;
  }

  private async closeConnectionEntry(entry: SharedConnection): Promise<void> {
    await withTimeout(entry.adb.close(), 1000).catch(() => {});
    if (entry.device.raw.raw.opened) {
      await entry.device.raw.raw.close().catch(() => {});
    }
  }

  private async closeOrphanedUsbDevices(serial?: string): Promise<void> {
    if (!this.manager) return;
    try {
      const devices = await this.manager.getDevices();
      await Promise.all(
        devices
          .filter((dev) => (!serial || serial === '*' || dev.serial === serial) && dev.raw.opened)
          .map((dev) => dev.raw.close().catch(() => {}))
      );
    } catch {
      // Ignore enumeration errors
    }
  }

  async releaseAdb(serial: string): Promise<void> {
    const entry = this.connections.get(serial);
    if (!entry) return;
    entry.refCount -= 1;
    if (entry.refCount <= 0) {
      this.connections.delete(serial);
      await this.closeConnectionEntry(entry);
    }
  }

  async forceRelease(serial: string): Promise<void> {
    const entry = this.connections.get(serial);
    if (entry) {
      this.connections.delete(serial);
      await this.closeConnectionEntry(entry);
    }
    await this.closeOrphanedUsbDevices(serial);
  }

  async forceReleaseAll(): Promise<void> {
    const entries = Array.from(this.connections.values());
    this.connections.clear();
    await Promise.all(entries.map((entry) => this.closeConnectionEntry(entry)));
    await this.closeOrphanedUsbDevices('*');
  }

  async clearSavedDevices(): Promise<number> {
    await this.forceReleaseAll();
    if (!this.manager) return 0;

    const devices = await this.manager.getDevices();
    let forgotten = 0;
    for (const dev of devices) {
      if (dev.raw.opened) {
        await dev.raw.close().catch(() => {});
      }
      const rawUsb = dev.raw as typeof dev.raw & { forget?: () => Promise<void> };
      if (typeof rawUsb.forget === 'function') {
        await rawUsb.forget().catch(() => {});
      }
      forgotten += 1;
    }
    return forgotten;
  }

  async startLogcat(
    device: WebUsbDeviceInfo,
    handlers: WebUsbStreamHandlers
  ): Promise<() => Promise<void>> {
    let closed = false;
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let batch: string[] = [];

    const flushBatch = () => {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (batch.length === 0) return;
      const lines = batch;
      batch = [];
      handlers.onLines(lines);
    };

    const scheduleFlush = () => {
      if (!flushTimer) {
        flushTimer = setTimeout(flushBatch, 50);
      }
    };

    const adb = await this.acquireAdb(device, handlers.onAuthPrompt);
    let proc;
    try {
      proc = await adb.subprocess.noneProtocol.spawn(['logcat', '-v', 'threadtime']);
    } catch (err) {
      await this.releaseAdb(device.serial);
      throw err;
    }
    handlers.onOpen?.();

    const decoder = new TextDecoder();
    const splitter = new LineSplitter();
    const reader = proc.output.getReader();

    const readLoop = async () => {
      try {
        while (!closed) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            const text = decoder.decode(value, { stream: true });
            const lines = splitter.push(text);
            if (lines.length > 0) {
              batch.push(...lines);
              if (batch.length >= 200) {
                flushBatch();
              } else {
                scheduleFlush();
              }
            }
          }
        }
        const tail = decoder.decode();
        const tailLines = [...splitter.push(tail), ...splitter.flush()];
        if (tailLines.length > 0) {
          batch.push(...tailLines);
        }
        flushBatch();
        if (!closed) {
          handlers.onExit?.();
        }
      } catch (err) {
        if (!closed) {
          const formatted = formatWebUsbError(err);
          if (formatted) {
            handlers.onError?.(formatted);
          }
          handlers.onExit?.();
        }
      }
    };

    void readLoop();

    return async () => {
      if (closed) return;
      closed = true;
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      try {
        await reader.cancel();
      } catch {
        // Ignore cancel errors on shutdown
      }
      try {
        await proc.kill();
      } catch {
        // Ignore kill errors on shutdown
      }
      await this.releaseAdb(device.serial);
    };
  }

  async clearLogcat(device: WebUsbDeviceInfo): Promise<void> {
    const adb = await this.acquireAdb(device);
    try {
      await adb.subprocess.noneProtocol.spawnWaitText(['logcat', '-c']);
    } finally {
      await this.releaseAdb(device.serial);
    }
  }

  async runShellCommand(
    device: WebUsbDeviceInfo,
    command: string,
    handlers: ShellCommandHandlers,
    onAuthPrompt?: () => void
  ): Promise<RunningShellCommand> {
    const adb = await this.acquireAdb(device, onAuthPrompt);
    let released = false;
    const releaseOnce = async () => {
      if (released) return;
      released = true;
      await this.releaseAdb(device.serial);
    };

    try {
      const running = await runAdbShellCommand(adb, command, handlers);
      const done = running.done.finally(() => releaseOnce());
      return {
        done,
        kill: async () => {
          await running.kill();
          await releaseOnce();
        }
      };
    } catch (err) {
      await releaseOnce();
      throw err;
    }
  }
}
