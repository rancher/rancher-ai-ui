/**
 * Element picker used to select an area of the Rancher UI.
 *
 * While active, the element under the mouse is highlighted. Click (or Enter) confirms the selection,
 * ArrowUp/ArrowDown widen/narrow the highlighted area and Escape cancels.
 * Elements matching the `exclude` selectors (e.g. the chat panel) are ignored.
 */

export const HIGHLIGHT_TEST_ID = 'rancher-ai-ui-screenshot-highlight';

interface AreaSelectorOptions {
  exclude?: string[];
  onSelect: (el: Element) => void; // eslint-disable-line no-unused-vars
  onCancel: () => void;
}

const BLOCKED_EVENTS = ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick', 'contextmenu'];

export class AreaSelector {
  private options: AreaSelectorOptions;
  private highlight: HTMLDivElement | null = null;
  private current: Element | null = null;
  private history: Element[] = [];
  private bodyCursor = '';

  constructor(options: AreaSelectorOptions) {
    this.options = options;

    this.onMove = this.onMove.bind(this);
    this.onClick = this.onClick.bind(this);
    this.onKeydown = this.onKeydown.bind(this);
    this.onBlocked = this.onBlocked.bind(this);
    this.update = this.update.bind(this);
  }

  get active(): boolean {
    return !!this.highlight;
  }

  start() {
    if (this.active) {
      return;
    }

    const highlight = document.createElement('div');

    highlight.setAttribute('data-testid', HIGHLIGHT_TEST_ID);
    highlight.setAttribute('aria-hidden', 'true');
    Object.assign(highlight.style, {
      position:      'fixed',
      display:       'none',
      pointerEvents: 'none',
      zIndex:        '10000',
      border:        '2px solid var(--primary)',
      borderRadius:  '4px',
      boxSizing:     'border-box',
    });

    const fill = document.createElement('div');

    Object.assign(fill.style, {
      width:           '100%',
      height:          '100%',
      backgroundColor: 'var(--primary)',
      opacity:         '0.15',
    });

    highlight.appendChild(fill);
    document.body.appendChild(highlight);
    this.highlight = highlight;

    this.bodyCursor = document.body.style.cursor;
    document.body.style.cursor = 'crosshair';

    document.addEventListener('mousemove', this.onMove, true);
    document.addEventListener('click', this.onClick, true);
    document.addEventListener('keydown', this.onKeydown, true);
    BLOCKED_EVENTS.forEach((e) => document.addEventListener(e, this.onBlocked, true));
    window.addEventListener('scroll', this.update, true);
    window.addEventListener('resize', this.update);
  }

  destroy() {
    document.removeEventListener('mousemove', this.onMove, true);
    document.removeEventListener('click', this.onClick, true);
    document.removeEventListener('keydown', this.onKeydown, true);
    BLOCKED_EVENTS.forEach((e) => document.removeEventListener(e, this.onBlocked, true));
    window.removeEventListener('scroll', this.update, true);
    window.removeEventListener('resize', this.update);

    if (this.highlight) {
      this.highlight.remove();
      this.highlight = null;
      document.body.style.cursor = this.bodyCursor;
    }

    this.current = null;
    this.history = [];
  }

  /**
   * Returns true if the element can be selected (not the page root nor an excluded area).
   */
  isSelectable(el: Element | null): el is Element {
    if (!el || !(el instanceof Element) || el === document.body || el === document.documentElement) {
      return false;
    }

    if (this.highlight?.contains(el)) {
      return false;
    }

    return !this.isExcluded(el);
  }

  private isExcluded(el: Element | null): boolean {
    return !!el && (this.options.exclude || []).some((selector) => !!el.closest(selector));
  }

  select(el: Element | null) {
    this.current = this.isSelectable(el) ? el : null;
    this.update();
  }

  private update() {
    if (!this.highlight) {
      return;
    }

    if (!this.current || !this.current.isConnected) {
      this.highlight.style.display = 'none';

      return;
    }

    const rect = this.current.getBoundingClientRect();

    Object.assign(this.highlight.style, {
      display: 'block',
      top:     `${ rect.top }px`,
      left:    `${ rect.left }px`,
      width:   `${ rect.width }px`,
      height:  `${ rect.height }px`,
    });
  }

  private onMove(event: MouseEvent) {
    const target = event.target as Element;

    if (target !== this.current) {
      this.history = [];
      this.select(target);
    }
  }

  private onBlocked(event: Event) {
    if (this.isSelectable(event.target as Element)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  private onClick(event: MouseEvent) {
    const target = event.target as Element;

    if (!this.isSelectable(target)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    // Keep a widened selection (ArrowUp) when clicking inside it
    const selected = this.current && this.current.contains(target) ? this.current : target;

    this.options.onSelect(selected);
  }

  private onKeydown(event: KeyboardEvent) {
    switch (event.key) {
    case 'Escape':
      event.preventDefault();
      event.stopPropagation();
      this.options.onCancel();
      break;
    case 'Enter':
      // Do not hijack Enter while typing in an excluded area (e.g. the chat input)
      if (this.current && !this.isExcluded(document.activeElement)) {
        event.preventDefault();
        event.stopPropagation();
        this.options.onSelect(this.current);
      }
      break;
    case 'ArrowUp': {
      const parent = this.current?.parentElement || null;

      if (this.current && this.isSelectable(parent)) {
        event.preventDefault();
        this.history.push(this.current);
        this.select(parent);
      }
      break;
    }
    case 'ArrowDown':
      if (this.history.length) {
        event.preventDefault();
        this.select(this.history.pop() || null);
      }
      break;
    default:
      break;
    }
  }
}
