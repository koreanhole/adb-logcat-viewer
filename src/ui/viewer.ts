import { filterEntries, matchesFilter } from '../core/filter';
import { parseLogLine, parseLogText } from '../core/parser';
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
import { VirtualLogList } from './virtual-list';

const MAX_LIVE_ENTRIES = 100_000;
const TRIM_BATCH = 10_000;

type SourceMode = 'usb' | 'file';

const webUsb = new WebUsbAdbClient();

let mode: SourceMode = 'usb';
let allEntries: LogEntry[] = [];
let filteredEntries: LogEntry[] = [];
let nextId = 1;
let stopUsbStream: (() => Promise<void>) | null = null;
let isUsbStreaming = false;
let usbDevices: WebUsbDeviceInfo[] = [];
let usbErrorMessage: string | null = null;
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
  usbConnectBtn: document.getElementById('usb-connect-btn') as HTMLButtonElement,
  usbDeviceSelect: document.getElementById('usb-device-select') as HTMLSelectElement,
  usbStreamToggleBtn: document.getElementById('usb-stream-toggle-btn') as HTMLButtonElement,
  usbClearDeviceBtn: document.getElementById('usb-clear-device-btn') as HTMLButtonElement,
  fileControls: document.getElementById('file-controls') as HTMLDivElement,
  fileInput: document.getElementById('file-input') as HTMLInputElement,
  openFileBtn: document.getElementById('open-file-btn') as HTMLButtonElement,
  fileNameLabel: document.getElementById('file-name-label') as HTMLSpanElement,
  clearViewBtn: document.getElementById('clear-view-btn') as HTMLButtonElement,
  exportBtn: document.getElementById('export-btn') as HTMLButtonElement,
  wrapToggleBtn: document.getElementById('wrap-toggle-btn') as HTMLButtonElement,
  autoScrollToggleBtn: document.getElementById('autoscroll-toggle-btn') as HTMLButtonElement,
  statusPill: document.getElementById('status-pill') as HTMLSpanElement,
  countLabel: document.getElementById('count-label') as HTMLSpanElement,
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

function updateOverlay(): void {
  if (mode === 'usb' && usbErrorMessage) {
    el.stateOverlay.classList.remove('hidden');
    el.stateTitle.textContent = 'USB connection error';
    el.stateBody.textContent = usbErrorMessage;
    return;
  }

  if (allEntries.length === 0) {
    el.stateOverlay.classList.remove('hidden');
    if (mode === 'usb') {
      if (!webUsb.isSupported()) {
        el.stateTitle.textContent = 'WebUSB is unavailable in this browser';
        el.stateBody.textContent =
          'Use Google Chrome on desktop for Live USB, or switch to Log File to open a saved log.';
      } else if (isUsbStreaming) {
        el.stateTitle.textContent = 'Waiting for USB logcat output';
        el.stateBody.textContent =
          'Connected over USB. If prompted on your Android screen, approve USB debugging.';
      } else if (usbDevices.length > 0) {
        el.stateTitle.textContent = 'USB device paired';
        el.stateBody.textContent = 'Click Start to stream real-time logs over USB.';
      } else {
        el.stateTitle.textContent = 'Connect an Android device via USB';
        el.stateBody.textContent =
          'Click Connect USB to stream live logcat directly in Chrome, or switch to Log File to open a saved log.';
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

  if (allEntries.length > MAX_LIVE_ENTRIES) {
    allEntries.splice(0, TRIM_BATCH);
    filteredEntries = filterEntries(allEntries, filterState);
  } else {
    for (const entry of added) {
      if (matchesFilter(entry, filterState)) {
        filteredEntries.push(entry);
      }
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

function renderUsbDevices(preferredSerial?: string): void {
  el.usbDeviceSelect.replaceChildren();
  if (usbDevices.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'No USB device paired';
    el.usbDeviceSelect.appendChild(opt);
    el.usbStreamToggleBtn.disabled = true;
    el.usbClearDeviceBtn.disabled = true;
    return;
  }

  for (const dev of usbDevices) {
    const opt = document.createElement('option');
    opt.value = dev.serial;
    opt.textContent = dev.name;
    el.usbDeviceSelect.appendChild(opt);
  }

  if (preferredSerial && usbDevices.some((d) => d.serial === preferredSerial)) {
    el.usbDeviceSelect.value = preferredSerial;
  } else {
    el.usbDeviceSelect.value = usbDevices[0].serial;
  }
  el.usbStreamToggleBtn.disabled = false;
  el.usbClearDeviceBtn.disabled = false;
}

async function refreshUsbDevices(preferredSerial?: string): Promise<void> {
  if (!webUsb.isSupported()) {
    el.usbConnectBtn.disabled = true;
    renderUsbDevices();
    setStatus('WebUSB unavailable', 'error');
    updateOverlay();
    return;
  }

  usbDevices = await webUsb.listAuthorizedDevices();
  renderUsbDevices(preferredSerial);
  if (usbDevices.length > 0) {
    setStatus(`USB ready (${usbDevices.length})`, 'idle');
  } else {
    setStatus('Ready (Connect USB)', 'idle');
  }
  updateOverlay();
}

async function stopUsbLiveStream(): Promise<void> {
  if (stopUsbStream) {
    const fn = stopUsbStream;
    stopUsbStream = null;
    await fn();
  }
  isUsbStreaming = false;
  el.usbStreamToggleBtn.textContent = 'Start';
  el.usbStreamToggleBtn.classList.remove('btn-primary');
  if (!usbErrorMessage) {
    setStatus('Stopped', 'idle');
  }
  updateOverlay();
}

async function startUsbLiveStream(): Promise<void> {
  const serial = el.usbDeviceSelect.value;
  const device = usbDevices.find((d) => d.serial === serial);
  if (!device) {
    setStatus('No USB device selected', 'error');
    return;
  }

  await stopUsbLiveStream();
  usbErrorMessage = null;
  isUsbStreaming = true;
  el.usbStreamToggleBtn.textContent = 'Stop';
  el.usbStreamToggleBtn.classList.add('btn-primary');
  setStatus('Authorizing USB...', 'idle');
  updateOverlay();

  try {
    stopUsbStream = await webUsb.startLogcat(device, {
      onAuthPrompt: () => {
        setStatus('Check USB prompt on device...', 'idle');
      },
      onOpen: () => {
        setStatus(`Live: ${device.serial}`, 'live');
        updateOverlay();
      },
      onLines: (lines) => {
        appendLines(lines);
      },
      onError: (msg) => {
        usbErrorMessage = msg;
        setStatus('USB error', 'error');
        void stopUsbLiveStream();
      },
      onExit: () => {
        if (isUsbStreaming) {
          void stopUsbLiveStream();
        }
      }
    });
  } catch (err) {
    const msg = formatWebUsbError(err);
    usbErrorMessage = msg || null;
    if (msg) {
      setStatus('USB error', 'error');
    } else {
      setStatus('Cancelled', 'idle');
    }
    await stopUsbLiveStream();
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

  if (mode !== 'usb' && isUsbStreaming) {
    void stopUsbLiveStream();
  }

  usbErrorMessage = null;

  if (mode === 'usb') {
    void refreshUsbDevices();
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

// Mode tab bindings
el.modeUsbBtn.addEventListener('click', () => setMode('usb'));
el.modeFileBtn.addEventListener('click', () => setMode('file'));

// Live USB bindings
el.usbConnectBtn.addEventListener('click', async () => {
  usbErrorMessage = null;
  try {
    const dev = await webUsb.requestDevice();
    if (!dev) return;
    await refreshUsbDevices(dev.serial);
    await startUsbLiveStream();
  } catch (err) {
    const msg = formatWebUsbError(err);
    if (msg) {
      usbErrorMessage = msg;
      setStatus('USB error', 'error');
      updateOverlay();
    }
  }
});

el.usbStreamToggleBtn.addEventListener('click', () => {
  if (isUsbStreaming) {
    void stopUsbLiveStream();
  } else {
    void startUsbLiveStream();
  }
});

el.usbClearDeviceBtn.addEventListener('click', async () => {
  const serial = el.usbDeviceSelect.value;
  const device = usbDevices.find((d) => d.serial === serial);
  if (!device) return;
  try {
    await webUsb.clearLogcat(device);
    allEntries = [];
    filteredEntries = [];
    closeInspector();
    applyFilters();
  } catch (err) {
    const msg = formatWebUsbError(err);
    if (msg) {
      usbErrorMessage = msg;
      setStatus('USB error', 'error');
      updateOverlay();
    }
  }
});

// Shared controls
el.clearViewBtn.addEventListener('click', () => {
  allEntries = [];
  filteredEntries = [];
  closeInspector();
  applyFilters();
});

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

// Initial load: standalone Live USB mode
void refreshUsbDevices();
