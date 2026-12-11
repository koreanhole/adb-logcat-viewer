export type TakeoverMessageType =
  | 'takeover-request'
  | 'takeover-yielding'
  | 'takeover-done';

export interface TakeoverMessage {
  type: TakeoverMessageType;
  requestId: string;
  senderTabId: string;
  serial: string;
}

export interface SessionTakeoverOptions {
  hasActiveSession: (serial: string) => boolean;
  onYield: (serial: string) => Promise<void> | void;
  channelName?: string;
  channelFactory?: (name: string) => BroadcastChannel;
}

const DEFAULT_CHANNEL_NAME = 'adb-logcat-viewer-session';

function createTabId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export class SessionTakeover {
  private readonly tabId = createTabId();
  private readonly hasActiveSession: (serial: string) => boolean;
  private readonly onYield: (serial: string) => Promise<void> | void;
  private readonly channel: BroadcastChannel | null;
  private readonly pending = new Map<
    string,
    {
      yieldingTabs: Set<string>;
      doneTabs: Set<string>;
      onYielding?: () => void;
      onAllDone?: () => void;
    }
  >();

  constructor(opts: SessionTakeoverOptions) {
    this.hasActiveSession = opts.hasActiveSession;
    this.onYield = opts.onYield;
    const name = opts.channelName ?? DEFAULT_CHANNEL_NAME;

    if (opts.channelFactory) {
      this.channel = opts.channelFactory(name);
    } else if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(name);
    } else {
      this.channel = null;
    }

    if (this.channel) {
      this.channel.addEventListener('message', (event: MessageEvent<unknown>) => {
        void this.handleMessage(event.data as TakeoverMessage);
      });
    }
  }

  private async handleMessage(msg: TakeoverMessage): Promise<void> {
    if (!msg || typeof msg.type !== 'string' || msg.senderTabId === this.tabId) {
      return;
    }

    if (msg.type === 'takeover-request') {
      if (!this.hasActiveSession(msg.serial)) {
        return;
      }
      this.channel?.postMessage({
        type: 'takeover-yielding',
        requestId: msg.requestId,
        senderTabId: this.tabId,
        serial: msg.serial
      } satisfies TakeoverMessage);

      try {
        await this.onYield(msg.serial);
      } finally {
        this.channel?.postMessage({
          type: 'takeover-done',
          requestId: msg.requestId,
          senderTabId: this.tabId,
          serial: msg.serial
        } satisfies TakeoverMessage);
      }
      return;
    }

    const entry = this.pending.get(msg.requestId);
    if (!entry) return;

    if (msg.type === 'takeover-yielding') {
      entry.yieldingTabs.add(msg.senderTabId);
      entry.onYielding?.();
      return;
    }

    if (msg.type === 'takeover-done') {
      entry.doneTabs.add(msg.senderTabId);
      if (
        entry.yieldingTabs.size > 0 &&
        Array.from(entry.yieldingTabs).every((id) => entry.doneTabs.has(id))
      ) {
        entry.onAllDone?.();
      }
    }
  }

  async requestTakeover(
    serial: string,
    opts?: { probeMs?: number; yieldTimeoutMs?: number }
  ): Promise<boolean> {
    if (!this.channel) return false;

    const probeMs = opts?.probeMs ?? 120;
    const yieldTimeoutMs = opts?.yieldTimeoutMs ?? 2500;
    const requestId = createTabId();

    const state = {
      yieldingTabs: new Set<string>(),
      doneTabs: new Set<string>(),
      onYielding: undefined as (() => void) | undefined,
      onAllDone: undefined as (() => void) | undefined
    };
    this.pending.set(requestId, state);

    try {
      this.channel.postMessage({
        type: 'takeover-request',
        requestId,
        senderTabId: this.tabId,
        serial
      } satisfies TakeoverMessage);

      const hasYielder = await new Promise<boolean>((resolve) => {
        if (state.yieldingTabs.size > 0) {
          resolve(true);
          return;
        }
        const timer = setTimeout(() => {
          state.onYielding = undefined;
          resolve(state.yieldingTabs.size > 0);
        }, probeMs);
        state.onYielding = () => {
          clearTimeout(timer);
          state.onYielding = undefined;
          resolve(true);
        };
      });

      if (!hasYielder) {
        return false;
      }

      if (
        !Array.from(state.yieldingTabs).every((id) => state.doneTabs.has(id))
      ) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            state.onAllDone = undefined;
            resolve();
          }, yieldTimeoutMs);
          state.onAllDone = () => {
            clearTimeout(timer);
            state.onAllDone = undefined;
            resolve();
          };
        });
      }

      return true;
    } finally {
      this.pending.delete(requestId);
    }
  }

  dispose(): void {
    this.pending.clear();
    this.channel?.close();
  }
}
