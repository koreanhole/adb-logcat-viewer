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

interface ExtensionYieldMessage {
  type: 'adb-force-yield';
  serial: string;
}

interface ExtensionYieldResponse {
  ok: boolean;
  yielded: boolean;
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isExtensionTabsAvailable(): boolean {
  return (
    typeof chrome !== 'undefined' &&
    Boolean(chrome.tabs?.query) &&
    Boolean(chrome.tabs?.sendMessage) &&
    Boolean(chrome.runtime?.onMessage) &&
    Boolean(chrome.runtime?.getURL)
  );
}

export class SessionTakeover {
  private readonly tabId = createTabId();
  private readonly hasActiveSession: (serial: string) => boolean;
  private readonly onYield: (serial: string) => Promise<void> | void;
  private readonly channel: BroadcastChannel | null;
  private readonly runtimeMessageListener:
    | ((
        message: unknown,
        sender: chrome.runtime.MessageSender,
        sendResponse: (response?: unknown) => void
      ) => boolean | void)
    | null = null;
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
        void this.handleChannelMessage(event.data as TakeoverMessage);
      });
    }

    if (!opts.channelFactory && isExtensionTabsAvailable()) {
      this.runtimeMessageListener = (message, _sender, sendResponse) => {
        const msg = message as Partial<ExtensionYieldMessage> | null;
        if (!msg || msg.type !== 'adb-force-yield' || typeof msg.serial !== 'string') {
          return undefined;
        }
        if (!this.hasActiveSession(msg.serial)) {
          sendResponse({ ok: true, yielded: false } satisfies ExtensionYieldResponse);
          return undefined;
        }

        void Promise.resolve(this.onYield(msg.serial))
          .then(() => {
            sendResponse({ ok: true, yielded: true } satisfies ExtensionYieldResponse);
          })
          .catch(() => {
            sendResponse({ ok: false, yielded: true } satisfies ExtensionYieldResponse);
          });
        return true;
      };

      chrome.runtime.onMessage.addListener(this.runtimeMessageListener);
    }
  }

  private async handleChannelMessage(msg: TakeoverMessage): Promise<void> {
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

  private async requestExtensionTabsTakeover(
    serial: string,
    yieldTimeoutMs: number,
    settleMs: number
  ): Promise<boolean> {
    const viewerUrl = chrome.runtime.getURL('viewer.html');
    const [currentTab, tabs] = await Promise.all([
      chrome.tabs.getCurrent?.().catch(() => undefined) ?? Promise.resolve(undefined),
      chrome.tabs.query({ url: viewerUrl }).catch(() => [])
    ]);

    const otherTabIds = tabs
      .map((t) => t.id)
      .filter((id): id is number => typeof id === 'number' && id !== currentTab?.id);
    if (otherTabIds.length === 0) {
      return false;
    }

    const results = await Promise.all(
      otherTabIds.map(async (tabId) => {
        const sendPromise = new Promise<boolean>((resolve) => {
          try {
            chrome.tabs.sendMessage(
              tabId,
              { type: 'adb-force-yield', serial } satisfies ExtensionYieldMessage,
              (resp?: unknown) => {
                if (chrome.runtime.lastError) {
                  resolve(false);
                  return;
                }
                resolve(Boolean((resp as ExtensionYieldResponse | undefined)?.yielded));
              }
            );
          } catch {
            resolve(false);
          }
        });

        const timeoutPromise = sleep(yieldTimeoutMs).then(() => false);
        return Promise.race([sendPromise, timeoutPromise]);
      })
    );

    const anyYielded = results.some(Boolean);
    if (anyYielded && settleMs > 0) {
      await sleep(settleMs);
    }
    return anyYielded;
  }

  async requestTakeover(
    serial: string,
    opts?: { probeMs?: number; yieldTimeoutMs?: number; settleMs?: number }
  ): Promise<boolean> {
    const probeMs = opts?.probeMs ?? 450;
    const yieldTimeoutMs = opts?.yieldTimeoutMs ?? 3000;
    const settleMs = opts?.settleMs ?? 250;

    if (this.runtimeMessageListener && isExtensionTabsAvailable()) {
      return this.requestExtensionTabsTakeover(serial, yieldTimeoutMs, settleMs);
    }

    if (!this.channel) return false;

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

      if (!Array.from(state.yieldingTabs).every((id) => state.doneTabs.has(id))) {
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

      if (settleMs > 0) {
        await sleep(settleMs);
      }

      return true;
    } finally {
      this.pending.delete(requestId);
    }
  }

  dispose(): void {
    this.pending.clear();
    this.channel?.close();
    if (this.runtimeMessageListener && typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
      chrome.runtime.onMessage.removeListener(this.runtimeMessageListener);
    }
  }
}
