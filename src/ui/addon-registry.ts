export interface AddonDeviceContext {
  id: string;
  kind: 'adb' | 'usb';
  serial: string;
  label: string;
  ready: boolean;
}

export interface AddonPanel {
  readonly id: string;
  readonly label: string;
  mount(container: HTMLElement, actionsEl: HTMLElement): void;
  onDeviceChange?(device: AddonDeviceContext | null): void;
  onActivate?(): void;
  dispose?(): void;
}

interface RegisteredPanel {
  panel: AddonPanel;
  tabBtn: HTMLButtonElement;
  bodyEl: HTMLDivElement;
  actionsEl: HTMLDivElement;
}

export class AddonPanelHost {
  private readonly tablistEl: HTMLElement;
  private readonly actionsEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly panels = new Map<string, RegisteredPanel>();
  private activeId: string | null = null;
  private currentDevice: AddonDeviceContext | null = null;

  constructor(opts: {
    tablistEl: HTMLElement;
    actionsEl: HTMLElement;
    bodyEl: HTMLElement;
  }) {
    this.tablistEl = opts.tablistEl;
    this.actionsEl = opts.actionsEl;
    this.bodyEl = opts.bodyEl;
  }

  register(panel: AddonPanel): void {
    if (this.panels.has(panel.id)) {
      throw new Error(`Addon panel "${panel.id}" is already registered.`);
    }

    const tabId = `addon-tab-${panel.id}`;
    const panelId = `addon-panel-${panel.id}`;

    const tabBtn = document.createElement('button');
    tabBtn.id = tabId;
    tabBtn.type = 'button';
    tabBtn.className = 'addon-tab';
    tabBtn.setAttribute('role', 'tab');
    tabBtn.setAttribute('aria-selected', 'false');
    tabBtn.setAttribute('aria-controls', panelId);
    tabBtn.textContent = panel.label;
    tabBtn.addEventListener('click', () => this.activate(panel.id));
    tabBtn.addEventListener('keydown', (event) => {
      const ids = Array.from(this.panels.keys());
      const idx = ids.indexOf(panel.id);
      if (idx === -1 || ids.length <= 1) return;
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        const nextId = ids[(idx + 1) % ids.length];
        this.activate(nextId);
        this.panels.get(nextId)?.tabBtn.focus();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        const prevId = ids[(idx - 1 + ids.length) % ids.length];
        this.activate(prevId);
        this.panels.get(prevId)?.tabBtn.focus();
      }
    });

    const actionsWrapper = document.createElement('div');
    actionsWrapper.className = 'addon-actions-group hidden';

    const panelBody = document.createElement('div');
    panelBody.id = panelId;
    panelBody.className = 'addon-tabpanel hidden';
    panelBody.setAttribute('role', 'tabpanel');
    panelBody.setAttribute('aria-labelledby', tabId);

    this.tablistEl.appendChild(tabBtn);
    this.actionsEl.appendChild(actionsWrapper);
    this.bodyEl.appendChild(panelBody);

    panel.mount(panelBody, actionsWrapper);
    panel.onDeviceChange?.(this.currentDevice);

    this.panels.set(panel.id, {
      panel,
      tabBtn,
      bodyEl: panelBody,
      actionsEl: actionsWrapper
    });

    if (!this.activeId) {
      this.activate(panel.id);
    }
  }

  activate(id: string): void {
    const target = this.panels.get(id);
    if (!target) return;

    this.activeId = id;
    for (const [panelId, entry] of this.panels.entries()) {
      const active = panelId === id;
      entry.tabBtn.classList.toggle('active', active);
      entry.tabBtn.setAttribute('aria-selected', String(active));
      entry.tabBtn.tabIndex = active ? 0 : -1;
      entry.bodyEl.classList.toggle('hidden', !active);
      entry.actionsEl.classList.toggle('hidden', !active);
    }

    target.panel.onActivate?.();
  }

  setDevice(device: AddonDeviceContext | null): void {
    this.currentDevice = device;
    for (const entry of this.panels.values()) {
      entry.panel.onDeviceChange?.(device);
    }
  }

  dispose(): void {
    for (const entry of this.panels.values()) {
      entry.panel.dispose?.();
    }
    this.panels.clear();
  }
}
