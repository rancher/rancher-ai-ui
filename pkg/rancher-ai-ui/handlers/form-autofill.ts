import { Store } from 'vuex';
import { debounce } from 'lodash';
import { useI18n } from '@shell/composables/useI18n';
import {
  AGENT_NAME,
  AGENT_NAMESPACE,
  AGENT_REST_API_PATH,
  AGENT_WS_API_PATH,
  PRODUCT_NAME,
} from '../product';
import { Context, HookContextTag } from '../types';
import { YamlAutofillMode, isHealthyResourceState } from '../utils/yaml-autofill';
import {
  FormFieldDescriptor,
  FormFieldUpdate,
  buildFormAutofillPrompt,
  requestFormAutofill,
} from '../utils/form-autofill';
import { warn } from '../utils/log';

const BUTTON_TEST_ID = 'rancher-ai-ui-form-autofill';
const CHAT_CONTAINER_SELECTOR = '[data-testid="rancher-ai-ui-chat-container"]';
const FORM_SELECTOR = 'form.create-resource-container, form.cru__form, form[data-testid="cru-form"]';
const HIGHLIGHT_ATTR = 'data-rancher-ai-form-changed';
const REASON_ATTR = 'data-rancher-ai-form-reason';

interface FormModeInfo {
  mode: YamlAutofillMode;
  status: string;
  isCreate: boolean;
}

interface CollectedField {
  descriptor: FormFieldDescriptor;
  element: HTMLInputElement | HTMLTextAreaElement;
  container: HTMLElement;
}

function detectFormMode(store: Store<any>): FormModeInfo {
  const pathname = window.location?.pathname || '';
  const searchParams = new URLSearchParams(window.location?.search || '');
  const isCreate = pathname.endsWith('/create') || searchParams.get('mode') === 'create';

  if (isCreate) {
    return {
      mode:     'fill',
      status:   '',
      isCreate: true,
    };
  }

  const uiContext: Context[] = store.getters['ui-context/all'] || [];
  const detailsCtx = uiContext.find((c) => c.tag === HookContextTag.DetailsState);
  const detailsState = (detailsCtx?.value as any)?.state as string | undefined;
  const detailsDescription = (detailsCtx?.value as any)?.stateDescription as string | undefined;

  if (detailsState && !isHealthyResourceState(detailsState)) {
    return {
      mode:     'fix',
      status:   detailsDescription ? `${ detailsState } (${ detailsDescription })` : detailsState,
      isCreate: false,
    };
  }

  const badge = document.querySelector<HTMLElement>('.masthead .badge-state, header .badge-state, .title .badge-state');
  const badgeText = badge?.textContent?.trim() || '';

  if (badgeText && !isHealthyResourceState(badgeText)) {
    return {
      mode:     'fix',
      status:   badgeText,
      isCreate: false,
    };
  }

  return {
    mode:     'fill',
    status:   '',
    isCreate: false,
  };
}

function isVisibleElement(el: HTMLElement): boolean {
  if (el.offsetParent === null) {
    return false;
  }

  const rect = el.getBoundingClientRect();

  return rect.width > 0 && rect.height > 0;
}

function findFieldSection(el: HTMLElement, form: HTMLElement): string {
  let curr: HTMLElement | null = el.parentElement;

  while (curr && curr !== form) {
    const heading = curr.querySelector<HTMLElement>(':scope > h2, :scope > h3, :scope > h4');

    if (heading?.textContent?.trim()) {
      return heading.textContent.trim();
    }

    curr = curr.parentElement;
  }

  return '';
}

function collectFormFields(form: HTMLElement): CollectedField[] {
  const selector = 'input:not([type="hidden"]):not([type="file"]):not([type="submit"]):not([type="button"]):not([type="checkbox"]):not([type="radio"]):not([type="search"]), textarea';
  const elements = Array.from(form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(selector));
  const collected: CollectedField[] = [];

  elements.forEach((el) => {
    if (el.disabled || el.readOnly || !isVisibleElement(el)) {
      return;
    }

    // Skip internal vue-select / dropdown search boxes
    if (el.classList.contains('vs__search') || el.closest('.v-select')) {
      return;
    }

    const labeledWrapper = el.closest<HTMLElement>('.labeled-input');
    const labelEl = labeledWrapper?.querySelector<HTMLElement>('label') || (el.id ? form.querySelector<HTMLElement>(`label[for="${ el.id }"]`) : null);
    const rawLabel = labelEl?.textContent?.replace(/\s+/g, ' ').trim() || el.getAttribute('aria-label') || el.placeholder || el.name || '';
    const required = el.required || !!labeledWrapper?.querySelector('.required') || rawLabel.includes('*');
    const label = rawLabel.replace(/\*/g, '').trim();

    if (!label && !el.placeholder) {
      return;
    }

    const id = `field-${ collected.length }`;
    const section = findFieldSection(el, form);
    const invalid = !el.checkValidity() || !!el.validity?.badInput;

    collected.push({
      descriptor: {
        id,
        label:       label || el.placeholder || id,
        type:        el.tagName.toLowerCase() === 'textarea' ? 'textarea' : (el.type || 'text'),
        value:       el.value || '',
        placeholder: el.placeholder || undefined,
        required:    required || undefined,
        invalid:     invalid || undefined,
        section:     section || undefined,
      },
      element:   el,
      container: labeledWrapper || el,
    });
  });

  return collected;
}

function setNativeInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');

  if (descriptor?.set) {
    descriptor.set.call(el, value);
  } else {
    el.value = value;
  }

  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

/**
 * Watches for Rancher Create/Edit resource forms (CruResource) and injects a sticky top-right
 * "Fill with Liz" / "Fix with Liz" badge button that fills or fixes form inputs reactively
 * and highlights every modified field with a Liz reason tooltip.
 */
class FormAutofillHandler {
  private initialized = false;
  private observer: MutationObserver | null = null;
  private highlightCleanups: WeakMap<HTMLElement, () => void> = new WeakMap();

  public init(store: Store<any>) {
    if (this.initialized || typeof document === 'undefined') {
      return;
    }

    this.initialized = true;

    const scan = debounce(() => this.attachButtons(store), 250);

    scan();

    this.observer = new MutationObserver(() => scan());
    this.observer.observe(document.body, {
      childList: true,
      subtree:   true,
    });
  }

  private showNoChangesWarning(form: HTMLElement, stepperHost: HTMLElement, message: string) {
    this.highlightCleanups.get(form)?.();

    const pill = document.createElement('div');

    pill.setAttribute('data-testid', 'rancher-ai-ui-form-change-stepper');
    pill.style.display = 'inline-flex';
    pill.style.alignItems = 'center';
    pill.style.gap = '6px';
    pill.style.height = '24px';
    pill.style.minHeight = '24px';
    pill.style.padding = '0 8px';
    pill.style.borderRadius = '20px';
    pill.style.border = 'solid 1px var(--warning)';
    pill.style.background = 'var(--body-bg)';
    pill.style.color = 'var(--warning)';
    pill.style.fontSize = '11px';
    pill.style.lineHeight = '1';
    pill.style.whiteSpace = 'nowrap';

    const warnIcon = document.createElement('i');

    warnIcon.className = 'icon icon-warning';
    warnIcon.style.fontSize = '12px';
    warnIcon.style.lineHeight = '1';

    const text = document.createElement('span');

    text.textContent = message;

    const closeBtn = document.createElement('button');

    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.title = 'Dismiss';
    closeBtn.style.border = 'none';
    closeBtn.style.background = 'transparent';
    closeBtn.style.color = 'inherit';
    closeBtn.style.padding = '0 3px';
    closeBtn.style.minHeight = '20px';
    closeBtn.style.height = '20px';
    closeBtn.style.lineHeight = '1';
    closeBtn.style.fontSize = '13px';
    closeBtn.style.cursor = 'pointer';

    const cleanup = () => {
      pill.remove();
      this.highlightCleanups.delete(form);
    };

    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    });

    pill.appendChild(warnIcon);
    pill.appendChild(text);
    pill.appendChild(closeBtn);
    stepperHost.prepend(pill);

    this.highlightCleanups.set(form, cleanup);
  }

  private highlightChangedFields(
    form: HTMLElement,
    stepperHost: HTMLElement,
    changed: { container: HTMLElement; element: HTMLInputElement | HTMLTextAreaElement; label: string; reason: string }[]
  ) {
    this.highlightCleanups.get(form)?.();

    if (!changed.length) {
      return;
    }

    const tooltip = document.createElement('div');

    tooltip.setAttribute('data-testid', 'rancher-ai-ui-form-change-tooltip');
    tooltip.style.position = 'fixed';
    tooltip.style.zIndex = '1000';
    tooltip.style.pointerEvents = 'none';
    tooltip.style.display = 'none';
    tooltip.style.alignItems = 'center';
    tooltip.style.gap = '6px';
    tooltip.style.maxWidth = '380px';
    tooltip.style.padding = '6px 10px';
    tooltip.style.borderRadius = '6px';
    tooltip.style.border = '1px solid var(--secondary-border, var(--primary))';
    tooltip.style.background = 'var(--body-bg)';
    tooltip.style.color = 'var(--body-text)';
    tooltip.style.fontSize = '12px';
    tooltip.style.lineHeight = '1.35';
    tooltip.style.boxShadow = '0 4px 12px rgba(0, 0, 0, 0.22)';

    const tooltipIcon = document.createElement('i');

    tooltipIcon.className = 'icon icon-ai';
    tooltipIcon.style.color = 'var(--on-secondary, var(--primary))';
    tooltipIcon.style.flexShrink = '0';

    const tooltipText = document.createElement('span');

    tooltip.appendChild(tooltipIcon);
    tooltip.appendChild(tooltipText);
    document.body.appendChild(tooltip);

    const hideTooltip = () => {
      tooltip.style.display = 'none';
    };

    const showTooltipForContainer = (container: HTMLElement) => {
      if (!isVisibleElement(container)) {
        hideTooltip();

        return;
      }

      const reason = container.getAttribute(REASON_ATTR);

      if (!reason) {
        hideTooltip();

        return;
      }

      tooltipText.textContent = reason;
      tooltip.style.display = 'inline-flex';

      const rect = container.getBoundingClientRect();
      const tipRect = tooltip.getBoundingClientRect();
      const top = rect.top - tipRect.height - 6 >= 8 ? rect.top - tipRect.height - 6 : rect.bottom + 6;
      const left = Math.min(Math.max(8, rect.left + 8), window.innerWidth - tipRect.width - 8);

      tooltip.style.top = `${ Math.round(top) }px`;
      tooltip.style.left = `${ Math.round(left) }px`;
    };

    const clearContainer = (container: HTMLElement) => {
      container.removeAttribute(HIGHLIGHT_ATTR);
      container.removeAttribute(REASON_ATTR);
      container.style.backgroundColor = '';
      container.style.boxShadow = '';
      container.style.borderColor = '';
    };

    const unbinders: (() => void)[] = [];

    changed.forEach(({ container, element, reason }) => {
      container.setAttribute(HIGHLIGHT_ATTR, 'true');
      container.setAttribute(REASON_ATTR, reason);
      container.style.backgroundColor = 'color-mix(in srgb, var(--primary) 12%, transparent)';
      container.style.boxShadow = 'inset 3px 0 0 var(--primary)';
      container.style.borderColor = 'var(--primary)';

      const onEnter = () => showTooltipForContainer(container);
      const onLeave = () => hideTooltip();
      const onUserInput = () => {
        clearContainer(container);
        hideTooltip();
      };

      container.addEventListener('mouseenter', onEnter);
      container.addEventListener('mouseleave', onLeave);
      element.addEventListener('beforeinput', onUserInput, { once: true });

      unbinders.push(() => {
        clearContainer(container);
        container.removeEventListener('mouseenter', onEnter);
        container.removeEventListener('mouseleave', onLeave);
        element.removeEventListener('beforeinput', onUserInput);
      });
    });

    // Compact change-stepper pill beside the sticky Liz badge
    const stepper = document.createElement('div');

    stepper.setAttribute('data-testid', 'rancher-ai-ui-form-change-stepper');
    stepper.style.display = 'inline-flex';
    stepper.style.alignItems = 'center';
    stepper.style.gap = '6px';
    stepper.style.height = '24px';
    stepper.style.minHeight = '24px';
    stepper.style.padding = '0 8px';
    stepper.style.borderRadius = '20px';
    stepper.style.border = 'solid 1px var(--secondary-border, var(--primary))';
    stepper.style.background = 'var(--secondary, var(--body-bg))';
    stepper.style.color = 'var(--on-secondary, var(--primary))';
    stepper.style.fontSize = '11px';
    stepper.style.lineHeight = '1';
    stepper.style.whiteSpace = 'nowrap';

    let currentIdx = 0;

    const statusBtn = document.createElement('button');

    statusBtn.type = 'button';
    statusBtn.style.border = 'none';
    statusBtn.style.background = 'transparent';
    statusBtn.style.color = 'inherit';
    statusBtn.style.padding = '0';
    statusBtn.style.minHeight = '20px';
    statusBtn.style.height = '20px';
    statusBtn.style.lineHeight = '1';
    statusBtn.style.fontSize = '11px';
    statusBtn.style.cursor = 'pointer';

    const makeIconBtn = (text: string, title: string) => {
      const b = document.createElement('button');

      b.type = 'button';
      b.textContent = text;
      b.title = title;
      b.style.border = 'none';
      b.style.background = 'transparent';
      b.style.color = 'inherit';
      b.style.padding = '0 3px';
      b.style.minHeight = '20px';
      b.style.height = '20px';
      b.style.lineHeight = '1';
      b.style.fontSize = '13px';
      b.style.cursor = 'pointer';

      return b;
    };

    const focusChange = (idx: number) => {
      currentIdx = (idx + changed.length) % changed.length;
      const item = changed[currentIdx];

      statusBtn.textContent = changed.length > 1 ? `${ currentIdx + 1 }/${ changed.length } · ${ item.label }` : `1 change · ${ item.label }`;

      item.container.scrollIntoView({
        behavior: 'smooth',
        block:    'center',
      });
    };

    statusBtn.addEventListener('mouseenter', () => {
      const item = changed[currentIdx];

      if (item) {
        showTooltipForContainer(item.container);
      }
    });

    statusBtn.addEventListener('mouseleave', hideTooltip);

    statusBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      focusChange(currentIdx);
    });

    stepper.appendChild(statusBtn);

    if (changed.length > 1) {
      const prevBtn = makeIconBtn('‹', 'Previous change');
      const nextBtn = makeIconBtn('›', 'Next change');

      prevBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        focusChange(currentIdx - 1);
      });
      nextBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        focusChange(currentIdx + 1);
      });

      stepper.appendChild(prevBtn);
      stepper.appendChild(nextBtn);
    }

    const closeBtn = makeIconBtn('×', 'Dismiss highlights');

    stepper.appendChild(closeBtn);
    stepperHost.prepend(stepper);

    const onScroll = () => hideTooltip();
    const onPointerDown = () => hideTooltip();
    const onKeyDown = () => hideTooltip();
    const onMouseMove = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;

      if (!target?.closest(`[${ HIGHLIGHT_ATTR }]`) && !target?.closest('[data-testid="rancher-ai-ui-form-change-stepper"]')) {
        hideTooltip();
      }
    };

    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('mousemove', onMouseMove, true);

    const cleanup = () => {
      hideTooltip();
      tooltip.remove();
      stepper.remove();
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('mousemove', onMouseMove, true);
      unbinders.forEach((fn) => fn());
      this.highlightCleanups.delete(form);
    };

    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    });

    this.highlightCleanups.set(form, cleanup);

    focusChange(0);
  }

  private attachButtons(store: Store<any>) {
    const forms = document.querySelectorAll<HTMLElement>(FORM_SELECTOR);

    forms.forEach((form) => {
      if (form.closest(CHAT_CONTAINER_SELECTOR)) {
        return;
      }

      // When switched to "Edit as YAML", YamlAutofill handles the editor instead
      const hasVisibleYamlEditor = Array.from(form.querySelectorAll<HTMLElement>('.yaml-editor')).some(isVisibleElement);

      if (hasVisibleYamlEditor) {
        form.querySelector('[data-testid="rancher-ai-ui-form-autofill-bar"]')?.remove();

        return;
      }

      if (form.querySelector(`[data-testid="${ BUTTON_TEST_ID }"]`)) {
        return;
      }

      if (!collectFormFields(form).length) {
        return;
      }

      const bar = this.createButton(store, form);

      form.appendChild(bar);
    });
  }

  private createButton(store: Store<any>, form: HTMLElement): HTMLElement {
    const { t } = useI18n(store);
    const height = 24;

    const bar = document.createElement('div');

    bar.setAttribute('data-testid', 'rancher-ai-ui-form-autofill-bar');
    bar.style.position = 'fixed';
    bar.style.zIndex = '20';
    bar.style.display = 'inline-flex';
    bar.style.alignItems = 'center';
    bar.style.gap = '6px';

    const button = document.createElement('button');

    const getLabels = (mode: YamlAutofillMode) => (mode === 'fix' ? {
      idle:    t('ai.formAutofill.fixLabel', {}, true),
      loading: t('ai.formAutofill.fixing', {}, true),
      tooltip: t('ai.formAutofill.fixTooltip', {}, true),
    } : {
      idle:    t('ai.formAutofill.label', {}, true),
      loading: t('ai.formAutofill.loading', {}, true),
      tooltip: t('ai.formAutofill.tooltip', {}, true),
    });

    const initialLabels = getLabels(detectFormMode(store).mode);

    button.type = 'button';
    button.setAttribute('data-testid', BUTTON_TEST_ID);
    button.title = initialLabels.tooltip;

    button.style.display = 'inline-flex';
    button.style.alignItems = 'center';
    button.style.minHeight = `${ height }px`;
    button.style.height = `${ height }px`;
    button.style.padding = '2px 5px';
    button.style.borderRadius = '20px';
    button.style.border = 'solid 1px var(--secondary-border, var(--primary))';
    button.style.color = 'var(--on-secondary, var(--primary))';
    button.style.background = 'var(--secondary, var(--body-bg))';
    button.style.cursor = 'pointer';
    button.style.transition = 'opacity 150ms ease';

    const icon = document.createElement('i');

    icon.className = 'icon icon-ai';
    icon.style.margin = '0';

    const label = document.createElement('span');

    label.className = 'banner-label';
    label.textContent = initialLabels.idle;
    label.style.display = 'inline-block';
    label.style.whiteSpace = 'nowrap';
    label.style.overflow = 'hidden';
    label.style.boxSizing = 'content-box';
    label.style.maxWidth = '0px';
    label.style.opacity = '0';
    label.style.transform = 'translateX(6px)';
    label.style.transition = 'max-width 160ms ease, opacity 160ms ease, transform 160ms ease';
    label.style.willChange = 'max-width, opacity, transform';

    button.appendChild(label);
    button.appendChild(icon);
    bar.appendChild(button);

    let isLoading = false;
    const mastheadEl = document.querySelector<HTMLElement>('.masthead');
    let isFormHovered = form.matches(':hover') || !!mastheadEl?.matches(':hover') || bar.matches(':hover');
    let isFormFocused = form.contains(document.activeElement);

    const updateVisibility = () => {
      const hasStepper = !!bar.querySelector('[data-testid="rancher-ai-ui-form-change-stepper"]');
      const visible = isFormHovered || isFormFocused || isLoading || hasStepper;

      button.style.opacity = visible ? '1' : '0';
      button.style.pointerEvents = visible ? 'auto' : 'none';
    };

    let rafId: number | null = null;
    let resizeObserver: ResizeObserver | null = null;

    const cleanupPosition = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      window.removeEventListener('scroll', schedulePositionUpdate, true);
      window.removeEventListener('resize', schedulePositionUpdate);
      resizeObserver?.disconnect();
    };

    const updatePosition = () => {
      if (!form.isConnected) {
        cleanupPosition();

        return;
      }

      const rect = form.getBoundingClientRect();
      const header = document.querySelector<HTMLElement>('header.header');
      const headerBottom = header ? header.getBoundingClientRect().bottom : 55;
      const titleEl = document.querySelector<HTMLElement>('.masthead h1, main h1, .title h1, h1');
      const titleRect = titleEl ? titleEl.getBoundingClientRect() : null;
      const anchorTop = titleRect && titleRect.height > 0 ? titleRect.top + (titleRect.height - height) / 2 : rect.top - height - 8;
      const minTop = Math.max(anchorTop, headerBottom + 8);
      const maxTop = rect.bottom - height - 8;

      if (maxTop < minTop || rect.width <= 0 || rect.height <= 0) {
        bar.style.visibility = 'hidden';

        return;
      }

      bar.style.visibility = 'visible';
      bar.style.top = `${ Math.round(minTop) }px`;
      bar.style.right = `${ Math.round(Math.max(12, window.innerWidth - rect.right)) }px`;
    };

    function schedulePositionUpdate() {
      if (rafId !== null) {
        return;
      }

      rafId = requestAnimationFrame(() => {
        rafId = null;
        updatePosition();
      });
    }

    updatePosition();
    updateVisibility();

    window.addEventListener('scroll', schedulePositionUpdate, true);
    window.addEventListener('resize', schedulePositionUpdate);

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => schedulePositionUpdate());
      resizeObserver.observe(form);
    }

    const onEnterRegion = () => {
      isFormHovered = true;
      updateVisibility();
    };

    const onLeaveRegion = () => {
      isFormHovered = form.matches(':hover') || !!mastheadEl?.matches(':hover') || bar.matches(':hover');
      updateVisibility();
    };

    form.addEventListener('mouseenter', onEnterRegion);
    form.addEventListener('mouseleave', onLeaveRegion);
    mastheadEl?.addEventListener('mouseenter', onEnterRegion);
    mastheadEl?.addEventListener('mouseleave', onLeaveRegion);
    bar.addEventListener('mouseenter', onEnterRegion);
    bar.addEventListener('mouseleave', onLeaveRegion);

    form.addEventListener('focusin', () => {
      isFormFocused = true;
      updateVisibility();
    });

    form.addEventListener('focusout', (e) => {
      if (!form.contains(e.relatedTarget as Node)) {
        isFormFocused = false;
        updateVisibility();
      }
    });

    const refreshModeLabels = () => {
      if (isLoading) {
        return;
      }

      const labels = getLabels(detectFormMode(store).mode);

      label.textContent = labels.idle;
      button.title = labels.tooltip;
    };

    const expand = () => {
      refreshModeLabels();

      const w = label.scrollWidth || (label.textContent || '').length * 8;

      label.style.maxWidth = `${ w + 6 }px`;
      label.style.marginLeft = '8px';
      label.style.opacity = '1';
      label.style.transform = 'translateX(0)';
      button.style.gap = '6px';
    };

    const collapse = () => {
      if (isLoading) {
        return;
      }

      label.style.maxWidth = '0px';
      label.style.marginLeft = '0';
      label.style.opacity = '0';
      label.style.transform = 'translateX(6px)';
      button.style.gap = '0';
    };

    button.addEventListener('mouseenter', expand);
    button.addEventListener('mouseleave', collapse);

    const setLoading = (loading: boolean, mode: YamlAutofillMode) => {
      const labels = getLabels(mode);

      isLoading = loading;
      button.disabled = loading;
      button.style.cursor = loading ? 'wait' : 'pointer';
      icon.className = loading ? 'icon icon-spinner icon-spin' : 'icon icon-ai';
      label.textContent = loading ? labels.loading : labels.idle;
      button.title = labels.tooltip;

      if (loading) {
        expand();
      } else if (!button.matches(':hover')) {
        collapse();
      }

      updateVisibility();
    };

    button.addEventListener('click', async(e) => {
      e.preventDefault();
      e.stopPropagation();

      if (button.disabled) {
        return;
      }

      const collected = collectFormFields(form);

      if (!collected.length) {
        return;
      }

      const { mode, status, isCreate } = detectFormMode(store);
      const pageTitle = document.querySelector<HTMLElement>('.masthead h1, header h1, .title h1, h1')?.textContent?.replace(/\s+/g, ' ').trim() || '';
      const prompt = buildFormAutofillPrompt({
        pageTitle,
        fields: collected.map((f) => f.descriptor),
        mode,
        isCreate,
        status,
      });
      const context = store.getters[`${ PRODUCT_NAME }/context/all`] || [];
      const wsUrl = `wss://${ window.location.host }/api/v1/namespaces/${ AGENT_NAMESPACE }/services/http:${ AGENT_NAME }:80/proxy/${ AGENT_WS_API_PATH }`;
      const apiBase = `/api/v1/namespaces/${ AGENT_NAMESPACE }/services/http:${ AGENT_NAME }:80/proxy/${ AGENT_REST_API_PATH }`;

      setLoading(true, mode);

      try {
        const updates: FormFieldUpdate[] = await requestFormAutofill({
          prompt,
          context,
          wsUrl,
          deleteChatUrl: (chatId) => `${ apiBase }/chats/${ chatId }`,
        });

        const byId = new Map(collected.map((f) => [f.descriptor.id, f]));
        const fallbackReason = t('ai.formAutofill.defaultChangeReason', {}, true);
        const changed: { container: HTMLElement; element: HTMLInputElement | HTMLTextAreaElement; label: string; reason: string }[] = [];

        updates.forEach((update) => {
          const target = byId.get(update.id);

          if (!target || target.element.disabled || target.element.readOnly) {
            return;
          }

          if (target.element.value !== update.value || target.element.validity?.badInput) {
            setNativeInputValue(target.element, update.value);
            changed.push({
              container: target.container,
              element:   target.element,
              label:     target.descriptor.label,
              reason:    update.reason || fallbackReason,
            });
          }
        });

        if (changed.length) {
          this.highlightChangedFields(form, bar, changed);
        } else {
          this.showNoChangesWarning(form, bar, t('ai.formAutofill.noChanges', {}, true));
        }
        updateVisibility();
      } catch (err: any) {
        warn('Failed to auto-fill form with Liz:', err);
        store.dispatch('growl/error', {
          title:   t('ai.formAutofill.errorTitle', {}, true),
          message: err?.message || t('ai.formAutofill.errorMessage', {}, true),
        }, { root: true }).catch(() => {});
      } finally {
        setLoading(false, mode);
      }
    });

    return bar;
  }
}

export default new FormAutofillHandler();
