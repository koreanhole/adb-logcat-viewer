import type { Adb } from '@yume-chan/adb';
import { filterEntries, matchesFilter } from '../core/filter';
import { NativeAdbClient, type NativeAdbDeviceInfo } from '../core/native-adb-client';
import { parseLogLine, parseLogText } from '../core/parser';
import {
  AndroidKeyCode,
  AndroidMotionEventAction,
  ScrcpyMirrorSession,
  clampSplitHeight,
  mapPointerToDevice
} from '../core/scrcpy-client';
import {
  ALL_LOG_LEVELS,
  type FilterState,
  type LogEntry,
  type LogLevel,
  type LogicalOperator
} from '../core/types';
import {
  WebUsbAdbClient,
  formatWebUsbError,
  type WebUsbDeviceInfo
} from '../core/webusb-client';
import { SessionTakeover } from '../core/session-takeover';
import { AddonPanelHost, type AddonDeviceContext } from './addon-registry';
import { AdbShellPanel } from './adb-shell-panel';
import { VirtualLogList } from './virtual-list';

const SPLIT_HEIGHT_STORAGE_KEY = 'adbLogcatMirrorHeight';

type SourceMode = 'usb' | 'file';

interface UnifiedDevice {
  id: string; // "adb:<serial>" or "usb:<serial>"
  kind: 'adb' | 'usb';
  serial: string;
  label: string;
  ready: boolean;
  usb?: WebUsbDeviceInfo;
}

const nativeAdb = new NativeAdbClient();
const webUsb = new WebUsbAdbClient();

let mode: SourceMode = 'usb';
let allEntries: LogEntry[] = [];
let filteredEntries: LogEntry[] = [];
let nextId = 1;
let stopLogcatStream: (() => Promise<void>) | null = null;
let isLogcatStreaming = false;
let logcatSessionToken = 0;
let activeLogcatSerial: string | null = null;
let mirrorSession: ScrcpyMirrorSession | null = null;
let mirrorCloser: (() => Promise<void>) | null = null;
let isMirroring = false;
let activeMirrorSerial: string | null = null;
let devices: UnifiedDevice[] = [];
let deviceErrorMessage: string | null = null;
let selectedEntry: LogEntry | null = null;

const filterState: FilterState = {
  levels: new Set<LogLevel>(ALL_LOG_LEVELS),
  tagQuery: '',
  tagOperator: 'OR',
  messageQuery: '',
  messageOperator: 'OR',
  caseSensitive: false
};

const el = {
  modeUsbBtn: document.getElementById('mode-usb-btn') as HTMLButtonElement,
  modeFileBtn: document.getElementById('mode-file-btn') as HTMLButtonElement,
  usbControls: document.getElementById('usb-controls') as HTMLDivElement,
  refreshDevicesBtn: document.getElementById('refresh-devices-btn') as HTMLButtonElement,
  usbConnectBtn: document.getElementById('usb-connect-btn') as HTMLButtonElement,
  clearDevicesBtn: document.getElementById('clear-devices-btn') as HTMLButtonElement,
  usbDeviceSelect: document.getElementById('usb-device-select') as HTMLSelectElement,
  usbStreamToggleBtn: document.getElementById('usb-stream-toggle-btn') as HTMLButtonElement,
  usbMirrorToggleBtn: document.getElementById('usb-mirror-toggle-btn') as HTMLButtonElement,
  fileControls: document.getElementById('file-controls') as HTMLDivElement,
  fileInput: document.getElementById('file-input') as HTMLInputElement,
  openFileBtn: document.getElementById('open-file-btn') as HTMLButtonElement,
  fileNameLabel: document.getElementById('file-name-label') as HTMLSpanElement,
  exportBtn: document.getElementById('export-btn') as HTMLButtonElement,
  clearLogcatBtn: document.getElementById('clear-logcat-btn') as HTMLButtonElement,
  wrapToggleBtn: document.getElementById('wrap-toggle-btn') as HTMLButtonElement,
  autoScrollToggleBtn: document.getElementById('autoscroll-toggle-btn') as HTMLButtonElement,
  statusPill: document.getElementById('status-pill') as HTMLSpanElement,
  countLabel: document.getElementById('count-label') as HTMLSpanElement,
  splitWorkspace: document.getElementById('split-workspace') as HTMLDivElement,
  mirrorPane: document.getElementById('mirror-pane') as HTMLElement,
  mirrorStage: document.getElementById('mirror-stage') as HTMLDivElement,
  mirrorEmpty: document.getElementById('mirror-empty') as HTMLDivElement,
  mirrorRes: document.getElementById('mirror-res') as HTMLSpanElement,
  addonTablist: document.getElementById('addon-tablist') as HTMLDivElement,
  addonActions: document.getElementById('addon-actions') as HTMLDivElement,
  addonBody: document.getElementById('addon-body') as HTMLDivElement,
  paneResizer: document.getElementById('pane-resizer') as HTMLDivElement,
  navBackBtn: document.getElementById('nav-back-btn') as HTMLButtonElement,
  navHomeBtn: document.getElementById('nav-home-btn') as HTMLButtonElement,
  navRecentsBtn: document.getElementById('nav-recents-btn') as HTMLButtonElement,
  navPowerBtn: document.getElementById('nav-power-btn') as HTMLButtonElement,
  navVolUpBtn: document.getElementById('nav-volup-btn') as HTMLButtonElement,
  navVolDownBtn: document.getElementById('nav-voldown-btn') as HTMLButtonElement,
  levelButtons: Array.from(document.querySelectorAll<HTMLButtonElement>('.level-btn')),
  tagFilterInput: document.getElementById('tag-filter-input') as HTMLInputElement,
  tagOpOr: document.getElementById('tag-op-or') as HTMLButtonElement,
  tagOpAnd: document.getElementById('tag-op-and') as HTMLButtonElement,
  msgFilterInput: document.getElementById('msg-filter-input') as HTMLInputElement,
  msgOpOr: document.getElementById('msg-op-or') as HTMLButtonElement,
  msgOpAnd: document.getElementById('msg-op-and') as HTMLButtonElement,
  caseToggleBtn: document.getElementById('case-toggle-btn') as HTMLButtonElement,
  resetFiltersBtn: document.getElementById('reset-filters-btn') as HTMLButtonElement,
  logContainer: document.getElementById('log-container') as HTMLElement,
  logViewport: document.getElementById('log-viewport') as HTMLElement,
  stateOverlay: document.getElementById('state-overlay') as HTMLDivElement,
  stateTitle: document.getElementById('state-title') as HTMLHeadingElement,
  stateBody: document.getElementById('state-body') as HTMLParagraphElement,
  dropOverlay: document.getElementById('drop-overlay') as HTMLDivElement,
  jumpBottomBtn: document.getElementById('jump-bottom-btn') as HTMLButtonElement,
  inspector: document.getElementById('inspector') as HTMLElement,
  inspectorMeta: document.getElementById('inspector-meta') as HTMLSpanElement,
  inspectorMessage: document.getElementById('inspector-message') as HTMLPreElement,
  inspectorFilterTagBtn: document.getElementById('inspector-filter-tag-btn') as HTMLButtonElement,
  inspectorCopyBtn: document.getElementById('inspector-copy-btn') as HTMLButtonElement,
  inspectorCloseBtn: document.getElementById('inspector-close-btn') as HTMLButtonElement
};

const virtualList = new VirtualLogList({
  container: el.logContainer,
  viewport: el.logViewport,
  onSelectEntry: (entry) => openInspector(entry),
  onTagClick: (tag) => appendTagToFilter(tag),
  onAutoScrollChange: (following) => {
    el.autoScrollToggleBtn.classList.toggle('active', following);
    el.autoScrollToggleBtn.setAttribute('aria-pressed', String(following));
    el.jumpBottomBtn.classList.toggle('hidden', following || filteredEntries.length === 0);
  }
});

function setStatus(text: string, variant: 'idle' | 'live' | 'error' = 'idle'): void {
  el.statusPill.textContent = text;
  el.statusPill.className = `status-text${variant === 'idle' ? '' : ` ${variant}`}`;
}

function updateCounts(): void {
  el.countLabel.textContent = `${filteredEntries.length} / ${allEntries.length}`;
}

function setNavButtonsEnabled(enabled: boolean): void {
  el.navBackBtn.disabled = !enabled;
  el.navHomeBtn.disabled = !enabled;
  el.navRecentsBtn.disabled = !enabled;
  el.navPowerBtn.disabled = !enabled;
  el.navVolUpBtn.disabled = !enabled;
  el.navVolDownBtn.disabled = !enabled;
}

function updateOverlay(): void {
  if (mode === 'usb' && deviceErrorMessage) {
    el.stateOverlay.classList.remove('hidden');
    el.stateTitle.textContent = 'Device connection error';
    el.stateBody.textContent = deviceErrorMessage;
    return;
  }

  if (allEntries.length === 0) {
    el.stateOverlay.classList.remove('hidden');
    if (mode === 'usb') {
      const readyCount = devices.filter((d) => d.ready).length;
      if (isLogcatStreaming) {
        el.stateTitle.textContent = 'Waiting for logcat output';
        el.stateBody.textContent = 'Connected to device. New log lines will appear here.';
      } else if (readyCount > 0) {
        el.stateTitle.textContent = 'Android device ready';
        el.stateBody.textContent = 'Click Start Logcat or Start Mirror in the toolbar.';
      } else {
        el.stateTitle.textContent = 'Connect an Android device or emulator';
        el.stateBody.textContent =
          'Start an Android Emulator and click Refresh, or click Connect USB to pair a physical device.';
      }
    } else {
      el.stateTitle.textContent = 'Open a saved log file';
      el.stateBody.textContent = 'Click Open Log File or drag and drop a .log or .txt file here.';
    }
    return;
  }

  if (filteredEntries.length === 0) {
    el.stateOverlay.classList.remove('hidden');
    el.stateTitle.textContent = 'No logs match current filters';
    el.stateBody.textContent = 'Adjust level toggles, Tag/Message queries, or click Reset.';
    return;
  }

  el.stateOverlay.classList.add('hidden');
}

function applyFilters(): void {
  filteredEntries = filterEntries(allEntries, filterState);
  virtualList.setEntries(filteredEntries);
  updateCounts();
  updateOverlay();
}

function appendLines(lines: string[]): void {
  if (lines.length === 0) return;

  let prev = allEntries[allEntries.length - 1];
  const added: LogEntry[] = [];

  for (const line of lines) {
    const entry = parseLogLine(line, nextId, prev);
    if (entry) {
      nextId += 1;
      allEntries.push(entry);
      added.push(entry);
      prev = entry;
    }
  }

  for (const entry of added) {
    if (matchesFilter(entry, filterState)) {
      filteredEntries.push(entry);
    }
  }

  virtualList.setEntries(filteredEntries);
  updateCounts();
  updateOverlay();
}

function appendTagToFilter(tag: string): void {
  const existing = el.tagFilterInput.value.trim();
  const terms = existing ? existing.split(/\s+/) : [];
  if (!terms.includes(tag)) {
    el.tagFilterInput.value = existing ? `${existing} ${tag}` : tag;
    filterState.tagQuery = el.tagFilterInput.value;
    applyFilters();
  }
}

function openInspector(entry: LogEntry): void {
  selectedEntry = entry;
  virtualList.setSelectedId(entry.id);
  el.inspectorMeta.textContent = `${entry.timestamp || 'no-time'} | ${entry.pid || '-'}/${entry.tid || '-'} | ${entry.level} | ${entry.tag}`;
  el.inspectorMessage.textContent = entry.message;
  el.inspector.classList.remove('hidden');
}

function closeInspector(): void {
  selectedEntry = null;
  virtualList.setSelectedId(null);
  el.inspector.classList.add('hidden');
}

function getSelectedDevice(): UnifiedDevice | undefined {
  const id = el.usbDeviceSelect.value;
  return devices.find((d) => d.id === id);
}

const addonHost = new AddonPanelHost({
  tablistEl: el.addonTablist,
  actionsEl: el.addonActions,
  bodyEl: el.addonBody
});

const adbShellPanel = new AdbShellPanel(async (command, handlers) => {
  const device = getSelectedDevice();
  if (!device || !device.ready) {
    throw new Error('No ready Android device selected.');
  }
  if (device.kind === 'adb') {
    return nativeAdb.runShellCommand(device.serial, command, handlers);
  }
  if (device.usb) {
    await sessionTakeover.requestTakeover(device.serial);
    return webUsb.runShellCommand(device.usb, command, handlers, () => {
      setStatus('Check USB prompt on device...', 'idle');
    });
  }
  throw new Error('No compatible device transport.');
});

addonHost.register(adbShellPanel);

function isRetryableWebUsbBusyError(err: unknown): boolean {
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

function withTimeout(promise: Promise<unknown>, ms: number): Promise<void> {
  return Promise.race([
    promise.then(() => undefined, () => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, ms))
  ]);
}

const sessionTakeover = new SessionTakeover({
  hasActiveSession: (serial) => {
    if (serial === '*') {
      return Boolean(activeLogcatSerial || activeMirrorSerial || webUsb.hasActiveConnection());
    }
    return (
      activeLogcatSerial === serial ||
      activeMirrorSerial === serial ||
      webUsb.hasActiveConnection(serial)
    );
  },
  onYield: async (serial) => {
    const matches = (current: string | null) =>
      Boolean(current && (serial === '*' || current === serial));

    const tasks: Promise<void>[] = [
      withTimeout(adbShellPanel.cancelActiveCommand(), 800)
    ];
    if (matches(activeLogcatSerial) || isLogcatStreaming) {
      tasks.push(withTimeout(stopLogcat(true), 1000));
    }
    if (matches(activeMirrorSerial) || isMirroring) {
      tasks.push(withTimeout(stopMirror(), 1000));
    }
    await Promise.all(tasks);

    if (serial === '*') {
      await webUsb.forceReleaseAll();
    } else {
      await webUsb.forceRelease(serial);
    }
    setStatus('Session moved to another tab', 'idle');
    updateOverlay();
  }
});

function syncAddonDevice(): void {
  const selected = getSelectedDevice();
  const ctx: AddonDeviceContext | null = selected
    ? {
        id: selected.id,
        kind: selected.kind,
        serial: selected.serial,
        label: selected.label,
        ready: selected.ready
      }
    : null;
  addonHost.setDevice(ctx);
}

function renderDevices(preferredId?: string): void {
  const previousId = preferredId ?? el.usbDeviceSelect.value;
  el.usbDeviceSelect.replaceChildren();

  if (devices.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'No device detected';
    el.usbDeviceSelect.appendChild(opt);
    el.usbStreamToggleBtn.disabled = true;
    el.usbMirrorToggleBtn.disabled = true;
    syncAddonDevice();
    return;
  }

  for (const dev of devices) {
    const opt = document.createElement('option');
    opt.value = dev.id;
    opt.textContent = dev.label;
    opt.disabled = !dev.ready;
    el.usbDeviceSelect.appendChild(opt);
  }

  if (previousId && devices.some((d) => d.id === previousId && d.ready)) {
    el.usbDeviceSelect.value = previousId;
  } else {
    const firstReady = devices.find((d) => d.ready);
    if (firstReady) {
      el.usbDeviceSelect.value = firstReady.id;
    }
  }

  const hasReady = devices.some((d) => d.ready);
  el.usbStreamToggleBtn.disabled = !hasReady;
  el.usbMirrorToggleBtn.disabled = !hasReady;
  syncAddonDevice();
}

async function refreshDevices(preferredId?: string): Promise<void> {
  const nextDevices: UnifiedDevice[] = [];

  if (nativeAdb.isAvailable()) {
    try {
      const adbList: NativeAdbDeviceInfo[] = await nativeAdb.listDevices();
      for (const dev of adbList) {
        nextDevices.push({
          id: `adb:${dev.serial}`,
          kind: 'adb',
          serial: dev.serial,
          label: `${dev.name} [${dev.state}]`,
          ready: dev.state === 'device'
        });
      }
    } catch {
      // Native host may not be installed; continue to WebUSB devices
    }
  }

  if (webUsb.isSupported()) {
    try {
      const usbList = await webUsb.listAuthorizedDevices();
      for (const dev of usbList) {
        if (nextDevices.some((d) => d.serial === dev.serial && d.ready)) {
          continue;
        }
        nextDevices.push({
          id: `usb:${dev.serial}`,
          kind: 'usb',
          serial: dev.serial,
          label: `${dev.name} [USB]`,
          ready: true,
          usb: dev
        });
      }
    } catch {
      // Ignore WebUSB enumeration failure
    }
  } else {
    el.usbConnectBtn.disabled = true;
  }

  devices = nextDevices;
  renderDevices(preferredId);

  const readyCount = devices.filter((d) => d.ready).length;
  if (readyCount > 0) {
    setStatus(`Ready (${readyCount} device${readyCount > 1 ? 's' : ''})`, 'idle');
  } else {
    setStatus('No devices', 'idle');
  }
  updateOverlay();
}

async function stopLogcat(silent = false): Promise<void> {
  logcatSessionToken += 1;
  activeLogcatSerial = null;
  if (stopLogcatStream) {
    const fn = stopLogcatStream;
    stopLogcatStream = null;
    await fn();
  }
  isLogcatStreaming = false;
  el.usbStreamToggleBtn.textContent = 'Start Logcat';
  el.usbStreamToggleBtn.classList.add('btn-primary');
  if (!silent && !deviceErrorMessage && !isMirroring) {
    setStatus('Stopped', 'idle');
  }
  updateOverlay();
}

async function startLogcat(): Promise<void> {
  const device = getSelectedDevice();
  if (!device || !device.ready) {
    setStatus('No device selected', 'error');
    return;
  }

  await stopLogcat(true);
  if (device.kind === 'usb') {
    await sessionTakeover.requestTakeover(device.serial);
  }
  const sessionToken = ++logcatSessionToken;
  deviceErrorMessage = null;
  isLogcatStreaming = true;
  activeLogcatSerial = device.serial;
  el.usbStreamToggleBtn.textContent = 'Stop Logcat';
  el.usbStreamToggleBtn.classList.remove('btn-primary');
  setStatus('Connecting logcat...', 'idle');
  updateOverlay();

  const handlers = {
    onAuthPrompt: () => {
      if (sessionToken !== logcatSessionToken) return;
      setStatus('Check USB prompt on device...', 'idle');
    },
    onOpen: () => {
      if (sessionToken !== logcatSessionToken) return;
      setStatus(`Live: ${device.serial}`, 'live');
      updateOverlay();
    },
    onLines: (lines: string[]) => {
      if (sessionToken !== logcatSessionToken) return;
      appendLines(lines);
    },
    onError: (msg: string) => {
      if (sessionToken !== logcatSessionToken) return;
      deviceErrorMessage = msg;
      setStatus('Logcat error', 'error');
      void stopLogcat();
    },
    onExit: () => {
      if (sessionToken !== logcatSessionToken) return;
      if (isLogcatStreaming) {
        void stopLogcat();
      }
    }
  };

  const openStream = async () => {
    if (device.kind === 'adb') {
      return nativeAdb.startLogcat(device.serial, handlers);
    }
    if (device.usb) {
      return webUsb.startLogcat(device.usb, handlers);
    }
    return null;
  };

  try {
    let closer: (() => Promise<void>) | null = null;
    try {
      closer = await openStream();
    } catch (err) {
      if (device.kind === 'usb' && isRetryableWebUsbBusyError(err)) {
        await new Promise((r) => setTimeout(r, 200));
        closer = await openStream();
      } else {
        throw err;
      }
    }
    if (sessionToken !== logcatSessionToken) {
      await closer?.();
      return;
    }
    stopLogcatStream = closer;
  } catch (err) {
    if (sessionToken !== logcatSessionToken) return;
    const msg = device.kind === 'usb'
      ? formatWebUsbError(err)
      : err instanceof Error
        ? err.message
        : String(err);
    deviceErrorMessage = msg || null;
    if (msg) {
      setStatus('Logcat error', 'error');
    } else {
      setStatus('Cancelled', 'idle');
    }
    await stopLogcat();
  }
}

async function clearLogcat(): Promise<void> {
  logcatSessionToken += 1;
  allEntries = [];
  filteredEntries = [];
  closeInspector();
  applyFilters();

  if (mode !== 'usb') {
    return;
  }

  const device = getSelectedDevice();
  if (!device || !device.ready) {
    return;
  }

  const wasStreaming = isLogcatStreaming;
  el.clearLogcatBtn.disabled = true;
  try {
    if (wasStreaming) {
      await stopLogcat(true);
    }
    if (device.kind === 'usb') {
      await sessionTakeover.requestTakeover(device.serial);
    }
    if (device.kind === 'adb') {
      await nativeAdb.clearLogcat(device.serial);
    } else if (device.usb) {
      await webUsb.clearLogcat(device.usb);
    }
    allEntries = [];
    filteredEntries = [];
    applyFilters();
    if (wasStreaming) {
      await startLogcat();
    } else if (!isMirroring) {
      setStatus('Logcat cleared', 'idle');
    }
  } catch (err) {
    const msg = device.kind === 'usb'
      ? formatWebUsbError(err)
      : err instanceof Error
        ? err.message
        : String(err);
    if (msg) {
      deviceErrorMessage = msg;
      setStatus('Clear error', 'error');
      updateOverlay();
    }
  } finally {
    el.clearLogcatBtn.disabled = false;
  }
}

async function stopMirror(): Promise<void> {
  const session = mirrorSession;
  const closer = mirrorCloser;
  mirrorSession = null;
  mirrorCloser = null;
  isMirroring = false;
  activeMirrorSerial = null;
  el.usbMirrorToggleBtn.textContent = 'Start Mirror';
  el.usbMirrorToggleBtn.classList.remove('active');
  setNavButtonsEnabled(false);
  el.mirrorRes.textContent = 'Idle';
  el.mirrorRes.removeAttribute('data-frames');
  el.mirrorStage.style.removeProperty('--mirror-aspect');
  el.mirrorEmpty.classList.remove('hidden');

  if (session) {
    await session.stop();
  }
  if (closer) {
    await closer();
  }
}

function attachMirrorInput(canvas: HTMLCanvasElement, session: ScrcpyMirrorSession): void {
  let pointerDown = false;

  const sendPointer = (action: AndroidMotionEventAction, event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const { pointerX, pointerY } = mapPointerToDevice(
      event.clientX,
      event.clientY,
      rect,
      session.videoWidth,
      session.videoHeight
    );
    void session.sendTouch(action, pointerX, pointerY);
  };

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    pointerDown = true;
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic pointer events without active pointerId
    }
    sendPointer(AndroidMotionEventAction.Down, event);
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!pointerDown) return;
    sendPointer(AndroidMotionEventAction.Move, event);
  });

  canvas.addEventListener('pointerup', (event) => {
    if (!pointerDown) return;
    pointerDown = false;
    sendPointer(AndroidMotionEventAction.Up, event);
  });

  canvas.addEventListener('pointercancel', (event) => {
    if (!pointerDown) return;
    pointerDown = false;
    sendPointer(AndroidMotionEventAction.Cancel, event);
  });

  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const { pointerX, pointerY } = mapPointerToDevice(
        event.clientX,
        event.clientY,
        rect,
        session.videoWidth,
        session.videoHeight
      );
      void session.sendScroll(pointerX, pointerY, event.deltaX, event.deltaY);
    },
    { passive: false }
  );
}

async function startMirror(): Promise<void> {
  const device = getSelectedDevice();
  if (!device || !device.ready) {
    setStatus('No device selected', 'error');
    return;
  }

  await stopMirror();
  await sessionTakeover.requestTakeover(device.serial);
  deviceErrorMessage = null;
  isMirroring = true;
  activeMirrorSerial = device.serial;
  el.usbMirrorToggleBtn.textContent = 'Stop Mirror';
  el.usbMirrorToggleBtn.classList.add('active');
  el.mirrorRes.textContent = 'Starting...';
  el.mirrorEmpty.classList.add('hidden');

  try {
    let adb: Adb;
    if (device.kind === 'adb') {
      const nativeConn = await nativeAdb.createAdb(device.serial);
      adb = nativeConn;
      mirrorCloser = async () => {
        await nativeConn.close().catch(() => {});
      };
    } else if (device.usb) {
      const usbDev = device.usb;
      const acquireUsb = () =>
        webUsb.acquireAdb(usbDev, () => {
          setStatus('Check USB prompt on device...', 'idle');
        });
      try {
        adb = await acquireUsb();
      } catch (err) {
        if (isRetryableWebUsbBusyError(err)) {
          await new Promise((r) => setTimeout(r, 200));
          adb = await acquireUsb();
        } else {
          throw err;
        }
      }
      mirrorCloser = async () => {
        await webUsb.releaseAdb(usbDev.serial);
      };
    } else {
      throw new Error('No compatible device transport.');
    }

    const session = new ScrcpyMirrorSession();
    mirrorSession = session;

    const canvas = await session.start(adb, {
      stageEl: el.mirrorStage,
      onVideoSize: (w, h) => {
        el.mirrorStage.style.setProperty('--mirror-aspect', `${w} / ${h}`);
        el.mirrorRes.textContent = `${w} x ${h}`;
        el.mirrorRes.dataset.frames = String(session.framesRendered);
      },
      onError: (msg) => {
        el.mirrorRes.textContent = 'Error';
        deviceErrorMessage = msg;
        updateOverlay();
      },
      onExit: () => {
        if (isMirroring) {
          void stopMirror();
        }
      }
    });

    attachMirrorInput(canvas, session);
    setNavButtonsEnabled(true);
    setStatus(`Live: ${device.serial}`, 'live');
  } catch (err) {
    const msg = device.kind === 'usb'
      ? formatWebUsbError(err)
      : err instanceof Error
        ? err.message
        : String(err);
    deviceErrorMessage = msg || null;
    if (msg) {
      setStatus('Mirror error', 'error');
    }
    await stopMirror();
    updateOverlay();
  }
}

function setMode(nextMode: SourceMode): void {
  if (mode === nextMode) return;
  mode = nextMode;

  el.modeUsbBtn.classList.toggle('active', mode === 'usb');
  el.modeUsbBtn.setAttribute('aria-selected', String(mode === 'usb'));
  el.modeFileBtn.classList.toggle('active', mode === 'file');
  el.modeFileBtn.setAttribute('aria-selected', String(mode === 'file'));

  el.usbControls.classList.toggle('hidden', mode !== 'usb');
  el.fileControls.classList.toggle('hidden', mode !== 'file');
  el.mirrorPane.classList.toggle('hidden', mode !== 'usb');
  el.paneResizer.classList.toggle('hidden', mode !== 'usb');

  if (mode !== 'usb') {
    if (isLogcatStreaming) void stopLogcat();
    if (isMirroring) void stopMirror();
  }

  deviceErrorMessage = null;

  if (mode === 'usb') {
    void refreshDevices();
  } else {
    setStatus('File mode', 'idle');
    updateOverlay();
  }
}

async function loadFile(file: File): Promise<void> {
  setMode('file');
  setStatus(`Loading ${file.name}...`, 'idle');
  const text = await file.text();
  allEntries = parseLogText(text, 1);
  nextId = allEntries.length + 1;
  el.fileNameLabel.textContent = file.name;
  closeInspector();
  applyFilters();
  setStatus(`Loaded ${file.name}`, 'idle');
}

function setOperator(target: 'tag' | 'msg', op: LogicalOperator): void {
  if (target === 'tag') {
    filterState.tagOperator = op;
    el.tagOpOr.classList.toggle('active', op === 'OR');
    el.tagOpOr.setAttribute('aria-pressed', String(op === 'OR'));
    el.tagOpAnd.classList.toggle('active', op === 'AND');
    el.tagOpAnd.setAttribute('aria-pressed', String(op === 'AND'));
  } else {
    filterState.messageOperator = op;
    el.msgOpOr.classList.toggle('active', op === 'OR');
    el.msgOpOr.setAttribute('aria-pressed', String(op === 'OR'));
    el.msgOpAnd.classList.toggle('active', op === 'AND');
    el.msgOpAnd.setAttribute('aria-pressed', String(op === 'AND'));
  }
  applyFilters();
}

function exportFilteredLogs(): void {
  const content = filteredEntries.map((entry) => entry.raw).join('\n');
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `logcat-filtered-${Date.now()}.log`;
  a.click();
  URL.revokeObjectURL(url);
}

// Split pane resizer
function applyMirrorPaneHeight(desiredHeight: number): void {
  const totalHeight = el.splitWorkspace.clientHeight || window.innerHeight - 48;
  const clamped = clampSplitHeight(desiredHeight, totalHeight);
  el.mirrorPane.style.height = `${clamped}px`;
  try {
    localStorage.setItem(SPLIT_HEIGHT_STORAGE_KEY, String(clamped));
  } catch {
    // Ignore storage errors
  }
}

try {
  const saved = Number(localStorage.getItem(SPLIT_HEIGHT_STORAGE_KEY));
  if (Number.isFinite(saved) && saved >= 140) {
    el.mirrorPane.style.height = `${saved}px`;
  }
} catch {
  // Ignore storage errors
}

el.paneResizer.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  const startY = event.clientY;
  const startHeight = el.mirrorPane.getBoundingClientRect().height;
  el.paneResizer.classList.add('dragging');
  el.paneResizer.setPointerCapture(event.pointerId);

  const onMove = (moveEvent: PointerEvent) => {
    const delta = moveEvent.clientY - startY;
    applyMirrorPaneHeight(startHeight + delta);
  };

  const onUp = () => {
    el.paneResizer.classList.remove('dragging');
    el.paneResizer.removeEventListener('pointermove', onMove);
    el.paneResizer.removeEventListener('pointerup', onUp);
    el.paneResizer.removeEventListener('pointercancel', onUp);
  };

  el.paneResizer.addEventListener('pointermove', onMove);
  el.paneResizer.addEventListener('pointerup', onUp);
  el.paneResizer.addEventListener('pointercancel', onUp);
});

el.paneResizer.addEventListener('keydown', (event) => {
  const current = el.mirrorPane.getBoundingClientRect().height;
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    applyMirrorPaneHeight(current + 24);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    applyMirrorPaneHeight(current - 24);
  }
});

// Mode tab bindings
el.modeUsbBtn.addEventListener('click', () => setMode('usb'));
el.modeFileBtn.addEventListener('click', () => setMode('file'));

// Device bindings
el.refreshDevicesBtn.addEventListener('click', () => void refreshDevices());
el.usbDeviceSelect.addEventListener('change', () => syncAddonDevice());

el.usbConnectBtn.addEventListener('click', async () => {
  deviceErrorMessage = null;
  try {
    const dev = await webUsb.requestDevice();
    if (!dev) return;
    await sessionTakeover.requestTakeover(dev.serial);
    const usbId = `usb:${dev.serial}`;
    const entry: UnifiedDevice = {
      id: usbId,
      kind: 'usb',
      serial: dev.serial,
      label: `${dev.name} [USB]`,
      ready: true,
      usb: dev
    };
    devices = [...devices.filter((d) => d.id !== usbId), entry];
    renderDevices(usbId);
    await startLogcat();
  } catch (err) {
    const msg = formatWebUsbError(err);
    if (msg) {
      deviceErrorMessage = msg;
      setStatus('USB error', 'error');
      updateOverlay();
    }
  }
});

el.clearDevicesBtn.addEventListener('click', async () => {
  el.clearDevicesBtn.disabled = true;
  deviceErrorMessage = null;
  try {
    await sessionTakeover.requestTakeover('*');
    await Promise.all([
      withTimeout(stopLogcat(true), 1000),
      withTimeout(stopMirror(), 1000),
      withTimeout(adbShellPanel.cancelActiveCommand(), 800)
    ]);
    const forgotten = await webUsb.clearSavedDevices();
    await refreshDevices();
    setStatus(
      forgotten > 0
        ? `Cleared ${forgotten} saved USB device${forgotten > 1 ? 's' : ''}`
        : 'Saved USB devices cleared',
      'idle'
    );
  } catch (err) {
    const msg = formatWebUsbError(err);
    if (msg) {
      deviceErrorMessage = msg;
      setStatus('Clear error', 'error');
      updateOverlay();
    }
  } finally {
    el.clearDevicesBtn.disabled = false;
  }
});

el.usbStreamToggleBtn.addEventListener('click', () => {
  if (isLogcatStreaming) {
    void stopLogcat();
  } else {
    void startLogcat();
  }
});

el.usbMirrorToggleBtn.addEventListener('click', () => {
  if (isMirroring) {
    void stopMirror();
  } else {
    void startMirror();
  }
});

// Hardware navigation buttons
el.navBackBtn.addEventListener('click', () => void mirrorSession?.sendKey(AndroidKeyCode.AndroidBack));
el.navHomeBtn.addEventListener('click', () => void mirrorSession?.sendKey(AndroidKeyCode.AndroidHome));
el.navRecentsBtn.addEventListener('click', () => void mirrorSession?.sendKey(AndroidKeyCode.AndroidAppSwitch));
el.navPowerBtn.addEventListener('click', () => void mirrorSession?.sendKey(AndroidKeyCode.Power));
el.navVolUpBtn.addEventListener('click', () => void mirrorSession?.sendKey(AndroidKeyCode.VolumeUp));
el.navVolDownBtn.addEventListener('click', () => void mirrorSession?.sendKey(AndroidKeyCode.VolumeDown));

// Shared controls
el.clearLogcatBtn.addEventListener('click', () => void clearLogcat());

el.exportBtn.addEventListener('click', exportFilteredLogs);

el.wrapToggleBtn.addEventListener('click', () => {
  const next = el.wrapToggleBtn.getAttribute('aria-pressed') !== 'true';
  el.wrapToggleBtn.setAttribute('aria-pressed', String(next));
  el.wrapToggleBtn.classList.toggle('active', next);
  virtualList.setWrapLines(next);
});

el.autoScrollToggleBtn.addEventListener('click', () => {
  const next = el.autoScrollToggleBtn.getAttribute('aria-pressed') !== 'true';
  el.autoScrollToggleBtn.setAttribute('aria-pressed', String(next));
  el.autoScrollToggleBtn.classList.toggle('active', next);
  el.jumpBottomBtn.classList.toggle('hidden', next || filteredEntries.length === 0);
  virtualList.setAutoScroll(next);
});

el.jumpBottomBtn.addEventListener('click', () => {
  el.autoScrollToggleBtn.setAttribute('aria-pressed', 'true');
  el.autoScrollToggleBtn.classList.add('active');
  el.jumpBottomBtn.classList.add('hidden');
  virtualList.setAutoScroll(true);
});

el.openFileBtn.addEventListener('click', () => el.fileInput.click());
el.fileInput.addEventListener('change', () => {
  const file = el.fileInput.files?.[0];
  if (file) void loadFile(file);
  el.fileInput.value = '';
});

for (const btn of el.levelButtons) {
  btn.addEventListener('click', () => {
    const level = btn.dataset.level as LogLevel;
    if (filterState.levels.has(level)) {
      filterState.levels.delete(level);
      btn.classList.remove('active');
      btn.setAttribute('aria-pressed', 'false');
    } else {
      filterState.levels.add(level);
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
    }
    applyFilters();
  });
}

el.tagFilterInput.addEventListener('input', () => {
  filterState.tagQuery = el.tagFilterInput.value;
  applyFilters();
});

el.msgFilterInput.addEventListener('input', () => {
  filterState.messageQuery = el.msgFilterInput.value;
  applyFilters();
});

el.tagOpOr.addEventListener('click', () => setOperator('tag', 'OR'));
el.tagOpAnd.addEventListener('click', () => setOperator('tag', 'AND'));
el.msgOpOr.addEventListener('click', () => setOperator('msg', 'OR'));
el.msgOpAnd.addEventListener('click', () => setOperator('msg', 'AND'));

el.caseToggleBtn.addEventListener('click', () => {
  filterState.caseSensitive = !filterState.caseSensitive;
  el.caseToggleBtn.classList.toggle('active', filterState.caseSensitive);
  el.caseToggleBtn.setAttribute('aria-pressed', String(filterState.caseSensitive));
  applyFilters();
});

el.resetFiltersBtn.addEventListener('click', () => {
  filterState.levels = new Set<LogLevel>(ALL_LOG_LEVELS);
  for (const btn of el.levelButtons) {
    btn.classList.add('active');
    btn.setAttribute('aria-pressed', 'true');
  }
  filterState.tagQuery = '';
  filterState.messageQuery = '';
  el.tagFilterInput.value = '';
  el.msgFilterInput.value = '';
  filterState.caseSensitive = false;
  el.caseToggleBtn.classList.remove('active');
  el.caseToggleBtn.setAttribute('aria-pressed', 'false');
  setOperator('tag', 'OR');
  setOperator('msg', 'OR');
});

el.inspectorFilterTagBtn.addEventListener('click', () => {
  if (selectedEntry?.tag) {
    appendTagToFilter(selectedEntry.tag);
  }
});

el.inspectorCopyBtn.addEventListener('click', async () => {
  if (selectedEntry) {
    await navigator.clipboard.writeText(selectedEntry.raw);
    el.inspectorCopyBtn.textContent = 'Copied';
    setTimeout(() => {
      el.inspectorCopyBtn.textContent = 'Copy Line';
    }, 1500);
  }
});

el.inspectorCloseBtn.addEventListener('click', closeInspector);

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && selectedEntry) {
    closeInspector();
  }
});

// Drag and drop log file support
el.logContainer.addEventListener('dragover', (event) => {
  event.preventDefault();
  el.dropOverlay.classList.remove('hidden');
});

el.logContainer.addEventListener('dragleave', (event) => {
  if (event.relatedTarget === null || !el.logContainer.contains(event.relatedTarget as Node)) {
    el.dropOverlay.classList.add('hidden');
  }
});

el.logContainer.addEventListener('drop', (event) => {
  event.preventDefault();
  el.dropOverlay.classList.add('hidden');
  const file = event.dataTransfer?.files?.[0];
  if (file) {
    void loadFile(file);
  }
});

window.addEventListener('pagehide', () => {
  void webUsb.forceReleaseAll();
  sessionTakeover.dispose();
});

// Initial load: auto-detect Native ADB & WebUSB devices
void refreshDevices();
