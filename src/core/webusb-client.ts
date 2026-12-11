import { Adb, AdbDaemonTransport } from '@yume-chan/adb';
import AdbWebCredentialStore from '@yume-chan/adb-credential-web';
import {
  AdbDaemonWebUsbDevice,
  AdbDaemonWebUsbDeviceManager
} from '@yume-chan/adb-daemon-webusb';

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
    return 'USB access was denied by the browser or OS.';
  }
  return msg;
}

function toDeviceInfo(dev: AdbDaemonWebUsbDevice): WebUsbDeviceInfo {
  const label = dev.name ? `${dev.name} (${dev.serial})` : dev.serial;
  return {
    serial: dev.serial,
    name: label,
    raw: dev
  };
}

export class WebUsbAdbClient {
  private readonly manager = AdbDaemonWebUsbDeviceManager.BROWSER;
  private readonly credentialStore = new AdbWebCredentialStore('ADB Logcat Viewer');
  private activeAdb: Adb | null = null;
  private activeSerial: string | null = null;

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

  async startLogcat(
    device: WebUsbDeviceInfo,
    handlers: WebUsbStreamHandlers
  ): Promise<() => Promise<void>> {
    let closed = false;
    let adb: Adb | null = null;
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

    handlers.onAuthPrompt?.();

    const connection = await device.raw.connect();
    const transport = await AdbDaemonTransport.authenticate({
      serial: device.serial,
      connection,
      credentialStore: this.credentialStore
    });

    adb = new Adb(transport);
    this.activeAdb = adb;
    this.activeSerial = device.serial;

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
      try {
        await adb?.close();
      } catch {
        // Ignore close errors
      }
      if (this.activeAdb === adb) {
        this.activeAdb = null;
        this.activeSerial = null;
      }
    };
  }

  async clearLogcat(device: WebUsbDeviceInfo): Promise<void> {
    if (this.activeAdb && this.activeSerial === device.serial) {
      await this.activeAdb.subprocess.noneProtocol.spawnWaitText(['logcat', '-c']);
      return;
    }

    const connection = await device.raw.connect();
    const transport = await AdbDaemonTransport.authenticate({
      serial: device.serial,
      connection,
      credentialStore: this.credentialStore
    });
    const adb = new Adb(transport);
    try {
      await adb.subprocess.noneProtocol.spawnWaitText(['logcat', '-c']);
    } finally {
      await adb.close();
    }
  }
}
