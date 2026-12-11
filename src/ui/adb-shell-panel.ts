import {
  normalizeAdbTerminalInput,
  type RunningShellCommand,
  type ShellCommandHandlers
} from '../core/adb-shell';
import type { AddonDeviceContext, AddonPanel } from './addon-registry';

const MAX_TERMINAL_LINES = 2000;
const MAX_HISTORY = 100;

type LineKind = 'cmd' | 'stdout' | 'stderr' | 'meta';

export type ShellExecutor = (
  command: string,
  handlers: ShellCommandHandlers
) => Promise<RunningShellCommand>;

export class AdbShellPanel implements AddonPanel {
  readonly id = 'adb-shell';
  readonly label = 'ADB Shell';

  private readonly execute: ShellExecutor;
  private device: AddonDeviceContext | null = null;
  private activeCommand: RunningShellCommand | null = null;
  private history: string[] = [];
  private historyIndex = -1;
  private draftInput = '';

  private outputEl!: HTMLDivElement;
  private promptEl!: HTMLSpanElement;
  private inputEl!: HTMLInputElement;
  private runBtn!: HTMLButtonElement;
  private clearBtn!: HTMLButtonElement;

  private partialLineEl: HTMLDivElement | null = null;
  private partialKind: LineKind | null = null;

  constructor(execute: ShellExecutor) {
    this.execute = execute;
  }

  mount(container: HTMLElement, actionsEl: HTMLElement): void {
    this.clearBtn = document.createElement('button');
    this.clearBtn.type = 'button';
    this.clearBtn.className = 'btn btn-sm';
    this.clearBtn.textContent = 'Clear';
    this.clearBtn.title = 'Clear terminal output (Ctrl+L)';
    this.clearBtn.addEventListener('click', () => this.clearOutput());
    actionsEl.appendChild(this.clearBtn);

    const root = document.createElement('div');
    root.className = 'terminal-panel';

    this.outputEl = document.createElement('div');
    this.outputEl.className = 'terminal-output';
    this.outputEl.setAttribute('role', 'log');
    this.outputEl.setAttribute('aria-live', 'polite');
    this.outputEl.tabIndex = 0;

    const form = document.createElement('form');
    form.className = 'terminal-input-row';

    this.promptEl = document.createElement('span');
    this.promptEl.className = 'terminal-prompt';
    this.promptEl.textContent = 'no device $';

    this.inputEl = document.createElement('input');
    this.inputEl.type = 'text';
    this.inputEl.className = 'terminal-input';
    this.inputEl.autocomplete = 'off';
    this.inputEl.spellcheck = false;
    this.inputEl.placeholder = 'Enter device shell command (e.g. getprop ro.product.model, help)';
    this.inputEl.setAttribute('aria-label', 'ADB shell command');

    this.runBtn = document.createElement('button');
    this.runBtn.type = 'submit';
    this.runBtn.className = 'btn btn-sm btn-primary';
    this.runBtn.textContent = 'Run';

    form.append(this.promptEl, this.inputEl, this.runBtn);
    root.append(this.outputEl, form);
    container.appendChild(root);

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (this.activeCommand) {
        void this.stopActiveCommand();
        return;
      }
      void this.submitCommand();
    });

    this.inputEl.addEventListener('keydown', (event) => this.handleKeyDown(event));
    this.outputEl.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') {
        event.preventDefault();
        this.clearOutput();
      } else if (event.ctrlKey && event.key.toLowerCase() === 'c' && this.activeCommand) {
        event.preventDefault();
        void this.stopActiveCommand();
      }
    });

    this.renderBanner();
    this.syncControls();
  }

  onDeviceChange(device: AddonDeviceContext | null): void {
    const prevSerial = this.device?.serial;
    const prevReady = this.device?.ready ?? false;
    this.device = device;
    const nextReady = Boolean(device?.ready);

    if (prevSerial !== device?.serial || prevReady !== nextReady) {
      if (this.activeCommand && (!nextReady || prevSerial !== device?.serial)) {
        void this.stopActiveCommand();
      }
      if (this.outputEl.childElementCount === 0 || (this.outputEl.childElementCount === 1 && this.outputEl.firstElementChild?.classList.contains('meta'))) {
        this.renderBanner();
      }
    }
    this.syncControls();
  }

  onActivate(): void {
    if (this.device?.ready && !this.inputEl.disabled) {
      this.inputEl.focus();
    }
  }

  dispose(): void {
    if (this.activeCommand) {
      void this.activeCommand.kill();
      this.activeCommand = null;
    }
  }

  async cancelActiveCommand(): Promise<void> {
    await this.stopActiveCommand();
  }

  private syncControls(): void {
    const ready = Boolean(this.device?.ready);
    const running = Boolean(this.activeCommand);
    this.promptEl.textContent = ready && this.device ? `${this.device.serial} $` : 'no device $';
    this.inputEl.disabled = !ready || running;
    this.runBtn.disabled = !ready;
    this.runBtn.textContent = running ? 'Stop' : 'Run';
    this.runBtn.classList.toggle('btn-primary', !running);
    this.runBtn.classList.toggle('btn-danger', running);
  }

  private renderBanner(): void {
    this.outputEl.replaceChildren();
    this.partialLineEl = null;
    this.partialKind = null;
    if (this.device?.ready) {
      this.appendLine(
        `ADB Shell ready for ${this.device.label}. Type "help" for examples.`,
        'meta'
      );
    } else {
      this.appendLine(
        'Select or connect a ready Android device to run ADB shell commands.',
        'meta'
      );
    }
  }

  private clearOutput(): void {
    this.outputEl.replaceChildren();
    this.partialLineEl = null;
    this.partialKind = null;
    if (!this.device?.ready) {
      this.renderBanner();
    }
  }

  private appendLine(text: string, kind: LineKind): void {
    this.partialLineEl = null;
    this.partialKind = null;
    const line = document.createElement('div');
    line.className = `terminal-line ${kind}`;
    line.textContent = text;
    this.outputEl.appendChild(line);
    this.trimLines();
    this.scrollToBottom();
  }

  private appendChunk(chunk: string, kind: 'stdout' | 'stderr'): void {
    if (!chunk) return;
    const normalized = chunk.replace(/\r\n/g, '\n');
    const parts = normalized.split('\n');

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (i === 0 && this.partialLineEl && this.partialKind === kind) {
        this.partialLineEl.textContent = `${this.partialLineEl.textContent ?? ''}${part}`;
      } else if (part.length > 0 || i < parts.length - 1) {
        const line = document.createElement('div');
        line.className = `terminal-line ${kind}`;
        line.textContent = part;
        this.outputEl.appendChild(line);
        this.partialLineEl = line;
        this.partialKind = kind;
      }

      if (i < parts.length - 1) {
        this.partialLineEl = null;
        this.partialKind = null;
      }
    }

    this.trimLines();
    this.scrollToBottom();
  }

  private trimLines(): void {
    while (this.outputEl.childElementCount > MAX_TERMINAL_LINES) {
      this.outputEl.firstElementChild?.remove();
    }
  }

  private scrollToBottom(): void {
    this.outputEl.scrollTop = this.outputEl.scrollHeight;
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (event.ctrlKey && event.key.toLowerCase() === 'c') {
      if (this.activeCommand) {
        event.preventDefault();
        void this.stopActiveCommand();
      }
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') {
      event.preventDefault();
      this.clearOutput();
      return;
    }
    if (event.key === 'ArrowUp') {
      if (this.history.length === 0) return;
      event.preventDefault();
      if (this.historyIndex === -1) {
        this.draftInput = this.inputEl.value;
        this.historyIndex = this.history.length - 1;
      } else if (this.historyIndex > 0) {
        this.historyIndex -= 1;
      }
      this.inputEl.value = this.history[this.historyIndex];
      return;
    }
    if (event.key === 'ArrowDown') {
      if (this.historyIndex === -1) return;
      event.preventDefault();
      if (this.historyIndex < this.history.length - 1) {
        this.historyIndex += 1;
        this.inputEl.value = this.history[this.historyIndex];
      } else {
        this.historyIndex = -1;
        this.inputEl.value = this.draftInput;
      }
    }
  }

  private async stopActiveCommand(): Promise<void> {
    const running = this.activeCommand;
    if (!running) return;
    this.activeCommand = null;
    await running.kill();
    this.appendLine('^C', 'meta');
    this.syncControls();
    this.inputEl.focus();
  }

  private async submitCommand(): Promise<void> {
    if (!this.device?.ready) return;

    const raw = this.inputEl.value;
    const parsed = normalizeAdbTerminalInput(raw);
    if (parsed.kind === 'empty') return;

    const trimmed = raw.trim();
    if (this.history[this.history.length - 1] !== trimmed) {
      this.history.push(trimmed);
      if (this.history.length > MAX_HISTORY) {
        this.history.shift();
      }
    }
    this.historyIndex = -1;
    this.draftInput = '';
    this.inputEl.value = '';

    if (parsed.kind === 'clear') {
      this.clearOutput();
      return;
    }

    if (parsed.kind === 'help') {
      this.appendLine(`$ ${trimmed}`, 'cmd');
      this.appendLine(
        [
          'Examples: getprop ro.product.model | pm list packages -3 | dumpsys battery | wm size | input keyevent 26',
          'Shortcuts: clear / Ctrl+L (clear output), Ctrl+C / Stop (interrupt running command), Up/Down (history)'
        ].join('\n'),
        'meta'
      );
      return;
    }

    if (parsed.kind === 'error') {
      this.appendLine(`$ ${trimmed}`, 'cmd');
      this.appendLine(parsed.message, 'stderr');
      return;
    }

    this.appendLine(`$ ${parsed.command}`, 'cmd');

    try {
      const running = await this.execute(parsed.command, {
        onStdout: (text) => this.appendChunk(text, 'stdout'),
        onStderr: (text) => this.appendChunk(text, 'stderr')
      });
      this.activeCommand = running;
      this.syncControls();

      const exitCode = await running.done;
      if (this.activeCommand === running) {
        this.activeCommand = null;
        if (exitCode !== null && exitCode !== 0) {
          this.appendLine(`[exit ${exitCode}]`, 'meta');
        }
      }
    } catch (err) {
      this.activeCommand = null;
      this.appendLine(err instanceof Error ? err.message : String(err), 'stderr');
    } finally {
      this.syncControls();
      this.inputEl.focus();
    }
  }
}
