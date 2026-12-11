import type { LogEntry } from '../core/types';

export interface VirtualListOptions {
  container: HTMLElement;
  viewport: HTMLElement;
  rowHeight?: number;
  overscan?: number;
  onSelectEntry: (entry: LogEntry) => void;
  onTagClick: (tag: string) => void;
  onAutoScrollChange?: (following: boolean) => void;
}

export class VirtualLogList {
  private entries: LogEntry[] = [];
  private selectedId: number | null = null;
  private wrapLines = false;
  private autoScroll = true;
  private readonly rowHeight: number;
  private readonly overscan: number;
  private readonly rowsLayer: HTMLDivElement;
  private rafPending = false;

  constructor(private readonly opts: VirtualListOptions) {
    this.rowHeight = opts.rowHeight ?? 22;
    this.overscan = opts.overscan ?? 20;

    this.rowsLayer = document.createElement('div');
    this.rowsLayer.className = 'log-rows';
    this.opts.viewport.appendChild(this.rowsLayer);

    this.opts.container.addEventListener('scroll', () => {
      this.handleScroll();
    });
  }

  setEntries(entries: LogEntry[]): void {
    this.entries = entries;
    if (this.autoScroll) {
      if (this.wrapLines && entries.length <= 5000) {
        this.render();
        this.scrollToBottom();
      } else {
        this.opts.viewport.style.height = `${entries.length * this.rowHeight}px`;
        this.scrollToBottom();
        this.render();
      }
      return;
    }
    this.render();
  }

  setWrapLines(wrap: boolean): void {
    this.wrapLines = wrap;
    this.opts.container.classList.toggle('wrap-lines', wrap);
    this.render();
  }

  setAutoScroll(enabled: boolean): void {
    this.autoScroll = enabled;
    if (enabled) {
      this.scrollToBottom();
      this.render();
    }
  }

  setSelectedId(id: number | null): void {
    this.selectedId = id;
    this.render();
  }

  scrollToBottom(): void {
    const el = this.opts.container;
    el.scrollTop = el.scrollHeight;
  }

  private handleScroll(): void {
    const el = this.opts.container;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distanceFromBottom <= this.rowHeight * 2;

    if (!atBottom && this.autoScroll) {
      this.autoScroll = false;
      this.opts.onAutoScrollChange?.(false);
    } else if (atBottom && !this.autoScroll) {
      this.autoScroll = true;
      this.opts.onAutoScrollChange?.(true);
    }

    if (!this.rafPending) {
      this.rafPending = true;
      requestAnimationFrame(() => {
        this.rafPending = false;
        this.render();
      });
    }
  }

  render(): void {
    const total = this.entries.length;
    if (total === 0) {
      this.opts.viewport.style.height = '0px';
      this.rowsLayer.replaceChildren();
      return;
    }

    // When line wrapping is enabled, render a capped window or full list if modest
    if (this.wrapLines && total <= 5000) {
      this.opts.viewport.style.height = 'auto';
      this.rowsLayer.style.position = 'relative';
      this.rowsLayer.style.transform = 'none';
      const fragment = document.createDocumentFragment();
      for (const entry of this.entries) {
        fragment.appendChild(this.createRow(entry));
      }
      this.rowsLayer.replaceChildren(fragment);
      return;
    }

    this.rowsLayer.style.position = 'absolute';
    // shortcut: assumes totalHeight stays under Chromium's ~33.5M px CSS height limit (~1.5M rows at 22px), add scroll-scale mapping if exceeded
    const totalHeight = total * this.rowHeight;
    this.opts.viewport.style.height = `${totalHeight}px`;

    const scrollTop = this.opts.container.scrollTop;
    const clientHeight = this.opts.container.clientHeight || 600;
    const startIdx = Math.max(0, Math.floor(scrollTop / this.rowHeight) - this.overscan);
    const visibleCount = Math.ceil(clientHeight / this.rowHeight) + this.overscan * 2;
    const endIdx = Math.min(total, startIdx + visibleCount);

    this.rowsLayer.style.transform = `translateY(${startIdx * this.rowHeight}px)`;

    const fragment = document.createDocumentFragment();
    for (let i = startIdx; i < endIdx; i++) {
      fragment.appendChild(this.createRow(this.entries[i]));
    }
    this.rowsLayer.replaceChildren(fragment);
  }

  private createRow(entry: LogEntry): HTMLDivElement {
    const row = document.createElement('div');
    row.className = `log-row lvl-${entry.level}${entry.id === this.selectedId ? ' selected' : ''}`;
    row.tabIndex = 0;
    row.setAttribute('role', 'row');
    row.dataset.id = String(entry.id);

    const timeEl = document.createElement('span');
    timeEl.className = 'col-time';
    timeEl.textContent = entry.isContinuation ? '' : entry.timestamp;

    const pidEl = document.createElement('span');
    pidEl.className = 'col-pid';
    pidEl.textContent = entry.isContinuation
      ? ''
      : entry.pid
        ? entry.tid
          ? `${entry.pid}/${entry.tid}`
          : entry.pid
        : '';

    const lvlEl = document.createElement('span');
    lvlEl.className = 'col-lvl';
    lvlEl.textContent = entry.level;

    const tagEl = document.createElement('span');
    tagEl.className = 'col-tag';
    tagEl.textContent = entry.isContinuation ? '' : entry.tag;
    tagEl.title = entry.tag ? `Filter tag: ${entry.tag}` : '';
    tagEl.addEventListener('click', (event) => {
      event.stopPropagation();
      if (entry.tag) {
        this.opts.onTagClick(entry.tag);
      }
    });

    const msgEl = document.createElement('span');
    msgEl.className = 'col-msg';
    msgEl.textContent = entry.message;

    row.append(timeEl, pidEl, lvlEl, tagEl, msgEl);

    const select = () => this.opts.onSelectEntry(entry);
    row.addEventListener('click', select);
    row.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        select();
      }
    });

    return row;
  }
}
