import { BridgeClient } from '../core/bridge-client';
import { filterEntries, matchesFilter } from '../core/filter';
import { parseLogLine, parseLogText } from '../core/parser';
import {
  ALL_LOG_LEVELS,
  type AdbDevice,
  type FilterState,
  type LogEntry,
  type LogLevel,
  type LogicalOperator
} from '../core/types';
import { VirtualLogList } from './virtual-list';

const MAX_LIVE_ENTRIES = 100_000;
const TRIM_BATCH = 10_000;

type SourceMode = 'live' | 'file';

const bridge = new BridgeClient();

let mode: SourceMode = 'live';
let allEntries: LogEntry[] = [];
let filteredEntries: LogEntry[] = [];
let nextId = 1;
let stopStream: (() => void) | null = null;
let isStreaming = false;
let bridgeOnline = false;
let devices: AdbDevice[] = [];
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
  modeLiveBtn: document.getElementById('mode-live-btn') as HTMLButtonElement,
  modeFileBtn: document.getElementById('mode-file-btn') as HTMLButtonElement,
  liveControls: document.getElementById('live-controls') as HTMLDivElement,
  fileControls: document.getElementById('file-controls') as HTMLDivElement,
  deviceSelect: document.getElementById('device-select') as HTMLSelectElement,
  refreshDevicesBtn: document.getElementById('refresh-devices-btn') as HTMLButtonElement,
  streamToggleBtn: document.getElementById('stream-toggle-btn') as HTMLButtonElement,
  clearDeviceBtn: document.getElementById('clear-device-btn') as HTMLButtonElement,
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
  stateActions: document.getElementById('state-actions') as HTMLDivElement,
  bridgeCmd: document.getElementById('bridge-cmd') as HTMLElement,
  copyCmdBtn: document.getElementById('copy-cmd-btn') as HTMLButtonElement,
  retryBridgeBtn: document.getElementById('retry-bridge-btn') as HTMLButtonElement,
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
  if (mode === 'live' && !bridgeOnline) {
    el.stateOverlay.classList.remove('hidden');
    el.stateTitle.textContent = 'Local ADB bridge is not running';
    el.stateBody.textContent =
      'Start the local bridge in your terminal to stream live ADB devices from Chrome.';
    el.stateActions.classList.remove('hidden');
    return;
  }

  el.stateActions.classList.add('hidden');

  if (allEntries.length === 0) {
    el.stateOverlay.classList.remove('hidden');
    if (mode === 'live') {
      if (isStreaming) {
        el.stateTitle.textContent = 'Waiting for logcat output';
        el.stateBody.textContent = 'Connected to device. New log lines will appear here.';
      } else {
        el.stateTitle.textContent =
          devices.length > 0 ? 'Ready to stream logcat' : 'No ADB devices detected';
        el.stateBody.textContent =
          devices.length > 0
            ? 'Click Start to stream real-time logs from the selected device.'
            : 'Connect an Android device or start an emulator, then click Refresh.';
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

function stopLiveStream(): void {
  if (stopStream) {
    stopStream();
    stopStream = null;
  }
  isStreaming = false;
  el.streamToggleBtn.textContent = 'Start';
  el.streamToggleBtn.classList.add('btn-primary');
  if (bridgeOnline) {
    setStatus('Stopped', 'idle');
  }
  updateOverlay();
}

function startLiveStream(): void {
  const serial = el.deviceSelect.value;
  if (!serial) {
    setStatus('No device selected', 'error');
    return;
  }
  stopLiveStream();
  isStreaming = true;
  el.streamToggleBtn.textContent = 'Stop';
  el.streamToggleBtn.classList.remove('btn-primary');
  setStatus('Connecting...', 'idle');
  updateOverlay();

  stopStream = bridge.connectLogcatStream(serial, {
    onOpen: () => {
      setStatus(`Live: ${serial}`, 'live');
      updateOverlay();
    },
    onLines: (lines) => {
      appendLines(lines);
    },
    onError: (msg) => {
      setStatus(msg, 'error');
      if (!isStreaming) return;
      stopLiveStream();
      void refreshDevices();
    },
    onExit: () => {
      stopLiveStream();
    }
  });
}

async function refreshDevices(): Promise<void> {
  setStatus('Checking bridge...', 'idle');
  try {
    await bridge.checkHealth();
    bridgeOnline = true;
    devices = await bridge.listDevices();
    const previous = el.deviceSelect.value;
    el.deviceSelect.replaceChildren();

    if (devices.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No ADB devices';
      el.deviceSelect.appendChild(opt);
      el.streamToggleBtn.disabled = true;
      el.clearDeviceBtn.disabled = true;
      setStatus('Bridge ready (0 devices)', 'idle');
    } else {
      for (const dev of devices) {
        const opt = document.createElement('option');
        opt.value = dev.serial;
        const label = dev.model ? `${dev.serial} (${dev.model}) [${dev.state}]` : `${dev.serial} [${dev.state}]`;
        opt.textContent = label;
        opt.disabled = dev.state !== 'device';
        el.deviceSelect.appendChild(opt);
      }
      if (previous && devices.some((d) => d.serial === previous && d.state === 'device')) {
        el.deviceSelect.value = previous;
      } else {
        const firstReady = devices.find((d) => d.state === 'device');
        if (firstReady) el.deviceSelect.value = firstReady.serial;
      }
      const hasReady = devices.some((d) => d.state === 'device');
      el.streamToggleBtn.disabled = !hasReady;
      el.clearDeviceBtn.disabled = !hasReady;
      setStatus(`Bridge ready (${devices.length} device${devices.length > 1 ? 's' : ''})`, 'idle');
    }
  } catch {
    bridgeOnline = false;
    devices = [];
    el.deviceSelect.replaceChildren();
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Bridge offline';
    el.deviceSelect.appendChild(opt);
    el.streamToggleBtn.disabled = true;
    el.clearDeviceBtn.disabled = true;
    setStatus('Bridge offline', 'error');
  }
  updateOverlay();
}

function setMode(nextMode: SourceMode): void {
  if (mode === nextMode) return;
  mode = nextMode;
  const isLive = mode === 'live';

  el.modeLiveBtn.classList.toggle('active', isLive);
  el.modeLiveBtn.setAttribute('aria-selected', String(isLive));
  el.modeFileBtn.classList.toggle('active', !isLive);
  el.modeFileBtn.setAttribute('aria-selected', String(!isLive));

  el.liveControls.classList.toggle('hidden', !isLive);
  el.fileControls.classList.toggle('hidden', isLive);

  if (!isLive && isStreaming) {
    stopLiveStream();
  }
  if (isLive) {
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

// Event bindings
el.modeLiveBtn.addEventListener('click', () => setMode('live'));
el.modeFileBtn.addEventListener('click', () => setMode('file'));

el.refreshDevicesBtn.addEventListener('click', () => void refreshDevices());
el.retryBridgeBtn.addEventListener('click', () => void refreshDevices());

el.streamToggleBtn.addEventListener('click', () => {
  if (isStreaming) stopLiveStream();
  else startLiveStream();
});

el.clearDeviceBtn.addEventListener('click', async () => {
  const serial = el.deviceSelect.value;
  if (!serial) return;
  try {
    await bridge.clearDeviceLogcat(serial);
    allEntries = [];
    filteredEntries = [];
    closeInspector();
    applyFilters();
  } catch (err) {
    setStatus(err instanceof Error ? err.message : 'Failed to clear device buffer', 'error');
  }
});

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

el.copyCmdBtn.addEventListener('click', async () => {
  await navigator.clipboard.writeText(el.bridgeCmd.textContent || 'npm run bridge');
  el.copyCmdBtn.textContent = 'Copied';
  setTimeout(() => {
    el.copyCmdBtn.textContent = 'Copy Command';
  }, 1500);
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

// Initial load
void refreshDevices();
