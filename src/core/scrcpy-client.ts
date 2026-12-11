import type { Adb } from '@yume-chan/adb';
import { AdbScrcpyClient, AdbScrcpyOptions3_3_3 } from '@yume-chan/adb-scrcpy';
import {
  AndroidKeyCode,
  AndroidKeyEventAction,
  AndroidKeyEventMeta,
  AndroidMotionEventAction,
  AndroidMotionEventButton,
  DefaultServerPath,
  ScrcpyPointerId,
  ScrcpyVideoCodecId
} from '@yume-chan/scrcpy';
import {
  BitmapVideoFrameRenderer,
  WebCodecsVideoDecoder
} from '@yume-chan/scrcpy-decoder-webcodecs';
import { ReadableStream, WritableStream } from '@yume-chan/stream-extra';

export interface PointerCoords {
  pointerX: number;
  pointerY: number;
}

export interface MirrorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Maps browser clientX/clientY coordinates on the mirror canvas to clamped
 * Android device pixel coordinates.
 */
export function mapPointerToDevice(
  clientX: number,
  clientY: number,
  rect: MirrorRect,
  videoWidth: number,
  videoHeight: number
): PointerCoords {
  if (rect.width <= 0 || rect.height <= 0 || videoWidth <= 0 || videoHeight <= 0) {
    return { pointerX: 0, pointerY: 0 };
  }
  const normX = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  const normY = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
  return {
    pointerX: Math.round(normX * videoWidth),
    pointerY: Math.round(normY * videoHeight)
  };
}

/**
 * Clamps the top mirror pane height within safe bounds so neither the mirror
 * pane nor the bottom log pane collapses.
 */
export function clampSplitHeight(
  desiredHeight: number,
  containerHeight: number,
  minTop = 140,
  minBottom = 160
): number {
  const maxTop = Math.max(minTop, containerHeight - minBottom);
  return Math.min(maxTop, Math.max(minTop, Math.round(desiredHeight)));
}

export interface ScrcpyMirrorHandlers {
  stageEl: HTMLElement;
  onVideoSize?: (width: number, height: number) => void;
  onError?: (message: string) => void;
  onExit?: () => void;
}

export class ScrcpyMirrorSession {
  private client: AdbScrcpyClient<AdbScrcpyOptions3_3_3<true>> | null = null;
  private decoder: WebCodecsVideoDecoder | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private closed = false;
  public videoWidth = 0;
  public videoHeight = 0;

  get framesRendered(): number {
    return this.decoder?.framesRendered ?? 0;
  }

  async start(adb: Adb, handlers: ScrcpyMirrorHandlers): Promise<HTMLCanvasElement> {
    if (!WebCodecsVideoDecoder.isSupported) {
      throw new Error('WebCodecs is not supported in this browser.');
    }

    const serverUrl =
      typeof chrome !== 'undefined' && chrome.runtime?.getURL
        ? chrome.runtime.getURL('assets/scrcpy-server.bin')
        : new URL('./assets/scrcpy-server.bin', location.href).href;
    const res = await fetch(serverUrl);
    if (!res.ok) {
      throw new Error(`Failed to load scrcpy-server.bin (${res.status})`);
    }
    const serverBytes = new Uint8Array(await res.arrayBuffer());
    const serverStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(serverBytes);
        controller.close();
      }
    });

    await AdbScrcpyClient.pushServer(adb, serverStream);

    const options = new AdbScrcpyOptions3_3_3({
      video: true,
      audio: false,
      control: true,
      tunnelForward: true,
      maxSize: 1080,
      videoBitRate: 4_000_000,
      maxFps: 30,
      cleanup: true
    });

    const client = await AdbScrcpyClient.start(adb, DefaultServerPath, options);
    this.client = client;

    // Drain server stdout/stderr so process never stalls
    void client.output
      .pipeTo(
        new WritableStream({
          write() {}
        })
      )
      .catch(() => {});

    const videoStream = await client.videoStream;
    const codecId = videoStream.metadata.codec ?? ScrcpyVideoCodecId.H264;

    const canvas = document.createElement('canvas');
    canvas.className = 'mirror-canvas';
    this.canvas = canvas;
    handlers.stageEl.appendChild(canvas);

    const renderer = new BitmapVideoFrameRenderer(canvas);
    const decoder = new WebCodecsVideoDecoder({
      codec: codecId,
      renderer
    });
    this.decoder = decoder;

    decoder.sizeChanged(({ width, height }) => {
      this.videoWidth = width;
      this.videoHeight = height;
      handlers.onVideoSize?.(width, height);
    });

    void videoStream.stream.pipeTo(decoder.writable).catch((err) => {
      if (!this.closed) {
        handlers.onError?.(err instanceof Error ? err.message : String(err));
      }
    });

    void client.exited
      .then(() => {
        if (!this.closed) {
          handlers.onExit?.();
        }
      })
      .catch((err) => {
        if (!this.closed) {
          handlers.onError?.(err instanceof Error ? err.message : String(err));
          handlers.onExit?.();
        }
      });

    return canvas;
  }

  async sendTouch(
    action: AndroidMotionEventAction,
    pointerX: number,
    pointerY: number
  ): Promise<void> {
    const controller = this.client?.controller;
    if (!controller || this.videoWidth <= 0 || this.videoHeight <= 0) return;

    const isDownOrMove =
      action === AndroidMotionEventAction.Down || action === AndroidMotionEventAction.Move;

    await controller.injectTouch({
      action,
      pointerId: ScrcpyPointerId.Finger,
      pointerX,
      pointerY,
      videoWidth: this.videoWidth,
      videoHeight: this.videoHeight,
      pressure: isDownOrMove ? 1 : 0,
      actionButton:
        action === AndroidMotionEventAction.Down
          ? AndroidMotionEventButton.Primary
          : AndroidMotionEventButton.None,
      buttons: isDownOrMove ? AndroidMotionEventButton.Primary : AndroidMotionEventButton.None
    });
  }

  async sendScroll(
    pointerX: number,
    pointerY: number,
    deltaX: number,
    deltaY: number
  ): Promise<void> {
    const controller = this.client?.controller;
    if (!controller || this.videoWidth <= 0 || this.videoHeight <= 0) return;

    await controller.injectScroll({
      pointerX,
      pointerY,
      videoWidth: this.videoWidth,
      videoHeight: this.videoHeight,
      scrollX: Math.max(-1, Math.min(1, -deltaX / 120)),
      scrollY: Math.max(-1, Math.min(1, -deltaY / 120)),
      buttons: 0
    });
  }

  async sendKey(keyCode: AndroidKeyCode): Promise<void> {
    const controller = this.client?.controller;
    if (!controller) return;

    await controller.injectKeyCode({
      action: AndroidKeyEventAction.Down,
      keyCode,
      repeat: 0,
      metaState: AndroidKeyEventMeta.None
    });
    await controller.injectKeyCode({
      action: AndroidKeyEventAction.Up,
      keyCode,
      repeat: 0,
      metaState: AndroidKeyEventMeta.None
    });
  }

  async stop(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    try {
      await this.client?.close();
    } catch {
      // Ignore close errors
    }
    try {
      this.decoder?.dispose();
    } catch {
      // Ignore dispose errors
    }
    this.canvas?.remove();
    this.client = null;
    this.decoder = null;
    this.canvas = null;
  }
}

export { AndroidKeyCode, AndroidMotionEventAction };
