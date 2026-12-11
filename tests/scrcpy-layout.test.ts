import { describe, expect, it } from 'vitest';
import { clampSplitHeight, mapPointerToDevice } from '../src/core/scrcpy-client';

describe('mapPointerToDevice', () => {
  it('maps normalized canvas coordinates to clamped device pixels', () => {
    const rect = { left: 100, top: 50, width: 300, height: 600 };
    expect(mapPointerToDevice(250, 350, rect, 1080, 2160)).toEqual({
      pointerX: 540,
      pointerY: 1080
    });
    expect(mapPointerToDevice(0, 0, rect, 1080, 2160)).toEqual({
      pointerX: 0,
      pointerY: 0
    });
    expect(mapPointerToDevice(999, 999, rect, 1080, 2160)).toEqual({
      pointerX: 1080,
      pointerY: 2160
    });
  });
});

describe('clampSplitHeight', () => {
  it('enforces minimum top and bottom pane heights', () => {
    expect(clampSplitHeight(50, 700, 140, 160)).toBe(140);
    expect(clampSplitHeight(650, 700, 140, 160)).toBe(540);
    expect(clampSplitHeight(300, 700, 140, 160)).toBe(300);
  });
});
