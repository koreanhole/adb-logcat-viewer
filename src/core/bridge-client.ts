import type { AdbDevice } from './types';

export const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:27183';

export interface HealthResponse {
  ok: boolean;
  adbPath?: string;
  version?: string;
  error?: string;
}

export interface StreamHandlers {
  onLines: (lines: string[]) => void;
  onOpen?: () => void;
  onError?: (message: string) => void;
  onExit?: (code: number | null) => void;
}

export class BridgeClient {
  constructor(public readonly baseUrl: string = DEFAULT_BRIDGE_URL) {}

  async checkHealth(): Promise<HealthResponse> {
    const res = await fetch(`${this.baseUrl}/api/health`);
    if (!res.ok) {
      throw new Error(`Bridge health check failed (${res.status})`);
    }
    return (await res.json()) as HealthResponse;
  }

  async listDevices(): Promise<AdbDevice[]> {
    const res = await fetch(`${this.baseUrl}/api/devices`);
    if (!res.ok) {
      throw new Error(`Failed to fetch devices (${res.status})`);
    }
    const data = (await res.json()) as { devices?: AdbDevice[]; error?: string };
    if (data.error && (!data.devices || data.devices.length === 0)) {
      throw new Error(data.error);
    }
    return data.devices ?? [];
  }

  async clearDeviceLogcat(serial: string): Promise<void> {
    const res = await fetch(
      `${this.baseUrl}/api/logcat/clear?serial=${encodeURIComponent(serial)}`,
      { method: 'POST' }
    );
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error || `Failed to clear logcat (${res.status})`);
    }
  }

  connectLogcatStream(serial: string, handlers: StreamHandlers): () => void {
    const url = `${this.baseUrl}/api/logcat/stream?serial=${encodeURIComponent(serial)}`;
    const source = new EventSource(url);

    source.onopen = () => {
      handlers.onOpen?.();
    };

    source.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data) as { lines?: string[] };
        if (Array.isArray(parsed.lines) && parsed.lines.length > 0) {
          handlers.onLines(parsed.lines);
        }
      } catch {
        // Ignore malformed SSE frame
      }
    };

    source.addEventListener('bridge-error', (event) => {
      const msgEvent = event as MessageEvent<string>;
      try {
        const payload = JSON.parse(msgEvent.data) as { error?: string };
        handlers.onError?.(payload.error || 'ADB stream error');
      } catch {
        handlers.onError?.('ADB stream error');
      }
    });

    source.addEventListener('bridge-exit', (event) => {
      const msgEvent = event as MessageEvent<string>;
      let code: number | null = null;
      try {
        const payload = JSON.parse(msgEvent.data) as { code?: number | null };
        code = payload.code ?? null;
      } catch {
        // Ignore parse error
      }
      source.close();
      handlers.onExit?.(code);
    });

    source.onerror = () => {
      handlers.onError?.('Disconnected from local ADB bridge.');
    };

    return () => {
      source.close();
    };
  }
}
