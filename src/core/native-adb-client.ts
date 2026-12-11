import {
  Adb,
  AdbReverseNotSupportedError,
  AdbServerClient
} from '@yume-chan/adb';
import {
  MaybeConsumable,
  ReadableStream
} from '@yume-chan/stream-extra';
import { LineSplitter, type WebUsbStreamHandlers } from './webusb-client';
import {
  runAdbShellCommand,
  type RunningShellCommand,
  type ShellCommandHandlers
} from './adb-shell';

export const NATIVE_HOST_NAME = 'com.adblogcat.host';

export interface NativeAdbDeviceInfo {
  serial: string;
  name: string;
  state: string;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

interface HostMessage {
  type: 'connected' | 'data' | 'closed' | 'error';
  id: number;
  data?: string;
  message?: string;
}

class NativeMessagingConnector implements AdbServerClient.ServerConnector {
  private port: chrome.runtime.Port | null = null;
  private nextSocketId = 1;
  private readonly handlers = new Map<number, (msg: HostMessage) => void>();

  private ensurePort(): chrome.runtime.Port {
    if (this.port) return this.port;
    if (typeof chrome === 'undefined' || !chrome.runtime?.connectNative) {
      throw new Error('Chrome Native Messaging is unavailable.');
    }

    const port = chrome.runtime.connectNative(NATIVE_HOST_NAME);
    this.port = port;

    port.onMessage.addListener((raw: unknown) => {
      const msg = raw as HostMessage;
      const handler = this.handlers.get(msg.id);
      handler?.(msg);
    });

    port.onDisconnect.addListener(() => {
      const errMsg = chrome.runtime.lastError?.message || 'Native host disconnected';
      this.port = null;
      for (const [id, handler] of this.handlers.entries()) {
        handler({ type: 'error', id, message: errMsg });
        handler({ type: 'closed', id });
      }
      this.handlers.clear();
    });

    return port;
  }

  async connect(): Promise<AdbServerClient.ServerConnection> {
    const port = this.ensurePort();
    const id = this.nextSocketId++;

    let resolveClosed!: () => void;
    const closedPromise = new Promise<undefined>((resolve) => {
      resolveClosed = () => resolve(undefined);
    });

    let readController!: ReadableStreamDefaultController<Uint8Array>;
    let streamClosed = false;

    const readable = new ReadableStream<Uint8Array>({
      start(controller) {
        readController = controller;
      },
      cancel: () => {
        if (!streamClosed) {
          streamClosed = true;
          try {
            port.postMessage({ type: 'close', id });
          } catch {
            // Ignore postMessage on disconnected port
          }
          this.handlers.delete(id);
          resolveClosed();
        }
      }
    });

    const writable = new MaybeConsumable.WritableStream<Uint8Array>({
      write: (chunk) => {
        port.postMessage({ type: 'write', id, data: bytesToBase64(chunk) });
      },
      close: () => {
        if (!streamClosed) {
          streamClosed = true;
          try {
            port.postMessage({ type: 'close', id });
          } catch {
            // Ignore
          }
          this.handlers.delete(id);
          resolveClosed();
        }
      }
    });

    await new Promise<void>((resolveConnect, rejectConnect) => {
      let connected = false;
      this.handlers.set(id, (msg) => {
        if (msg.type === 'connected') {
          connected = true;
          resolveConnect();
          return;
        }
        if (msg.type === 'data' && msg.data) {
          if (!streamClosed) {
            readController.enqueue(base64ToBytes(msg.data));
          }
          return;
        }
        if (msg.type === 'error') {
          const err = new Error(msg.message || 'Native host socket error');
          if (!connected) {
            this.handlers.delete(id);
            rejectConnect(err);
          } else if (!streamClosed) {
            streamClosed = true;
            try {
              readController.error(err);
            } catch {
              // Ignore if already closed
            }
            this.handlers.delete(id);
            resolveClosed();
          }
          return;
        }
        if (msg.type === 'closed') {
          if (!connected) {
            this.handlers.delete(id);
            rejectConnect(new Error('Native host closed before connecting'));
          } else if (!streamClosed) {
            streamClosed = true;
            try {
              readController.close();
            } catch {
              // Ignore
            }
            this.handlers.delete(id);
            resolveClosed();
          }
        }
      });

      port.postMessage({ type: 'connect', id });
    });

    return {
      readable,
      writable,
      closed: closedPromise,
      close: () => {
        if (!streamClosed) {
          streamClosed = true;
          try {
            port.postMessage({ type: 'close', id });
          } catch {
            // Ignore
          }
          try {
            readController.close();
          } catch {
            // Ignore
          }
          this.handlers.delete(id);
          resolveClosed();
        }
      }
    };
  }

  addReverseTunnel(): never {
    throw new AdbReverseNotSupportedError();
  }

  removeReverseTunnel(): Promise<void> {
    return Promise.resolve();
  }

  clearReverseTunnels(): Promise<void> {
    return Promise.resolve();
  }
}

export class NativeAdbClient {
  private readonly serverClient = new AdbServerClient(new NativeMessagingConnector());

  isAvailable(): boolean {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.connectNative);
  }

  async listDevices(): Promise<NativeAdbDeviceInfo[]> {
    const devices = await this.serverClient.getDevices(['device', 'offline', 'unauthorized']);
    return devices.map((d) => ({
      serial: d.serial,
      name: d.model ? `${d.model} (${d.serial})` : d.serial,
      state: d.state
    }));
  }

  async createAdb(serial: string): Promise<Adb> {
    return this.serverClient.createAdb({ serial });
  }

  async startLogcat(
    serial: string,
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

    const adb = await this.createAdb(serial);
    const proc = await adb.subprocess.noneProtocol.spawn(['logcat', '-v', 'threadtime']);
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
          handlers.onError?.(err instanceof Error ? err.message : String(err));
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
        // Ignore
      }
      try {
        await proc.kill();
      } catch {
        // Ignore
      }
      try {
        await adb.close();
      } catch {
        // Ignore
      }
    };
  }

  async clearLogcat(serial: string): Promise<void> {
    const adb = await this.createAdb(serial);
    try {
      await adb.subprocess.noneProtocol.spawnWaitText(['logcat', '-c']);
    } finally {
      await adb.close();
    }
  }

  async runShellCommand(
    serial: string,
    command: string,
    handlers: ShellCommandHandlers
  ): Promise<RunningShellCommand> {
    const adb = await this.createAdb(serial);
    let closed = false;
    const closeOnce = async () => {
      if (closed) return;
      closed = true;
      await adb.close().catch(() => {});
    };

    try {
      const running = await runAdbShellCommand(adb, command, handlers);
      const done = running.done.finally(() => closeOnce());
      return {
        done,
        kill: async () => {
          await running.kill();
          await closeOnce();
        }
      };
    } catch (err) {
      await closeOnce();
      throw err;
    }
  }
}
