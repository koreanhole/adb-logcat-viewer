import { describe, expect, it, vi } from 'vitest';
import { SessionTakeover } from '../src/core/session-takeover';

class MockBroadcastChannel extends EventTarget {
  private static readonly buses = new Map<string, Set<MockBroadcastChannel>>();
  private readonly name: string;

  constructor(name: string) {
    super();
    this.name = name;
    let peers = MockBroadcastChannel.buses.get(name);
    if (!peers) {
      peers = new Set();
      MockBroadcastChannel.buses.set(name, peers);
    }
    peers.add(this);
  }

  postMessage(data: unknown): void {
    const peers = MockBroadcastChannel.buses.get(this.name);
    if (!peers) return;
    for (const peer of peers) {
      if (peer !== this) {
        peer.dispatchEvent(new MessageEvent('message', { data }));
      }
    }
  }

  close(): void {
    MockBroadcastChannel.buses.get(this.name)?.delete(this);
  }
}

describe('SessionTakeover', () => {
  it('returns false quickly when no other tab holds the session', async () => {
    const factory = (name: string) =>
      new MockBroadcastChannel(name) as unknown as BroadcastChannel;

    const tab1 = new SessionTakeover({
      hasActiveSession: () => false,
      onYield: vi.fn(),
      channelName: 'test-no-holder',
      channelFactory: factory
    });

    const tookOver = await tab1.requestTakeover('emulator-5554', { probeMs: 30 });
    expect(tookOver).toBe(false);
    tab1.dispose();
  });

  it('forces an active holder tab to yield and waits for completion', async () => {
    const factory = (name: string) =>
      new MockBroadcastChannel(name) as unknown as BroadcastChannel;

    let tab1Active = true;
    const events: string[] = [];

    const tab1 = new SessionTakeover({
      hasActiveSession: (serial) => tab1Active && serial === 'ABC123',
      onYield: async (serial) => {
        events.push(`yield-start:${serial}`);
        await new Promise((r) => setTimeout(r, 25));
        tab1Active = false;
        events.push(`yield-done:${serial}`);
      },
      channelName: 'test-takeover',
      channelFactory: factory
    });

    const tab2 = new SessionTakeover({
      hasActiveSession: () => false,
      onYield: vi.fn(),
      channelName: 'test-takeover',
      channelFactory: factory
    });

    const tookOver = await tab2.requestTakeover('ABC123', {
      probeMs: 80,
      yieldTimeoutMs: 500,
      settleMs: 10
    });

    expect(tookOver).toBe(true);
    expect(tab1Active).toBe(false);
    expect(events).toEqual(['yield-start:ABC123', 'yield-done:ABC123']);

    tab1.dispose();
    tab2.dispose();
  });

  it('uses chrome.tabs messaging when extension runtime is available', async () => {
    const listeners: Array<
      (msg: unknown, sender: unknown, sendResponse: (r: unknown) => void) => boolean | void
    > = [];
    const onYield = vi.fn().mockResolvedValue(undefined);

    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        getURL: (p: string) => `chrome-extension://ext/${p}`,
        onMessage: {
          addListener: (fn: (typeof listeners)[number]) => listeners.push(fn),
          removeListener: vi.fn()
        }
      },
      tabs: {
        getCurrent: vi.fn().mockResolvedValue({ id: 2 }),
        query: vi.fn().mockResolvedValue([{ id: 1 }, { id: 2 }]),
        sendMessage: vi.fn((_tabId: number, msg: unknown, cb: (r: unknown) => void) => {
          listeners[0](msg, {}, cb);
        })
      }
    };

    try {
      const takeover = new SessionTakeover({
        hasActiveSession: (serial) => serial === 'USB1',
        onYield
      });

      const tookOver = await takeover.requestTakeover('USB1', { settleMs: 0 });
      expect(tookOver).toBe(true);
      expect(onYield).toHaveBeenCalledWith('USB1');
      takeover.dispose();
    } finally {
      delete (globalThis as unknown as { chrome?: unknown }).chrome;
    }
  });
});
