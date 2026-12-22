import { Store } from 'vuex';
import { debounce } from 'lodash';
import { EditorView } from '@codemirror/view';
import { useI18n } from '@shell/composables/useI18n';
import {
  AGENT_NAME,
  AGENT_NAMESPACE,
  AGENT_REST_API_PATH,
  AGENT_WS_API_PATH,
  PRODUCT_NAME,
} from '../product';
import { Context, HookContextTag } from '../types';
import {
  YamlAutofillMode,
  YamlChangeReason,
  buildYamlAutofillPrompt,
  computeChangedLineNumbers,
  isHealthyResourceState,
  requestYamlAutofillWithReasons,
  resolveLineReason,
} from '../utils/yaml-autofill';
import { warn } from '../utils/log';

const BUTTON_TEST_ID = 'rancher-ai-ui-yaml-autofill';
const CHAT_CONTAINER_SELECTOR = '[data-testid="rancher-ai-ui-chat-container"]';
const YAML_EDITOR_SELECTOR = '.yaml-editor .codemirror-container';
const HIGHLIGHT_ATTR = 'data-rancher-ai-changed';
const REASON_ATTR = 'data-rancher-ai-reason';

interface EditorModeInfo {
  mode: YamlAutofillMode;
  status: string;
  isCreate: boolean;
}

/**
 * Fetches the current resource YAML from Rancher using the exact same API
 * as @shell/components/ResourceDetail/index.vue (`followLink('view')` + `cleanForDownload`).
 */
async function fetchOriginalResourceYaml(store: Store<any>): Promise<string | null> {
  try {
    const route = store.state?.targetRoute || (store as any).$router?.currentRoute?.value;
    const params = route?.params || {};
    const resource = params.resource as string | undefined;
    const id = params.id as string | undefined;
    const namespace = params.namespace as string | undefined;

    if (!resource || !id) {
      return null;
    }

    const fqid = namespace ? `${ namespace }/${ id }` : id;
    const inStore = store.getters['currentStore']?.(resource) || 'cluster';
    let model = store.getters[`${ inStore }/byId`]?.(resource, fqid);

    if (!model) {
      model = await store.dispatch(`${ inStore }/find`, {
        type: resource,
        id:   fqid,
      });
    }

    if (!model?.hasLink?.('view')) {
      return null;
    }

    const response = await model.followLink('view', { headers: { accept: 'application/yaml' } });
    const rawYaml = response?.data || response;

    if (typeof rawYaml !== 'string' || !rawYaml.trim()) {
      return null;
    }

    if (typeof model.cleanForDownload === 'function') {
      return await model.cleanForDownload(rawYaml, { editing: true });
    }

    return rawYaml;
  } catch (err) {
    warn('Failed to fetch original resource YAML from Rancher:', err);

    return null;
  }
}

function detectEditorMode(store: Store<any>): EditorModeInfo {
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

  // Check Rancher UI context hook for resource state first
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

  // Fall back to the page header status badge (e.g. "ImagePullBackOff", "CrashLoopBackOff")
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

/**
 * Watches for editable Rancher YAML editors and injects a top-right "Fill with Liz" / "Fix with Liz"
 * button that asks Liz to complete or fix the YAML and writes the result directly into CodeMirror,
 * highlighting any lines changed by Liz.
 */
class YamlAutofillHandler {
  private initialized = false;
  private observer: MutationObserver | null = null;
  private highlightCleanups: WeakMap<HTMLElement, () => void> = new WeakMap();

  private highlightChangedLines(
    cmEditor: HTMLElement,
    view: EditorView,
    changedLines: number[],
    reasons: YamlChangeReason[] = [],
    fallbackReason = 'Updated by Liz AI'
  ) {
    this.highlightCleanups.get(cmEditor)?.();

    if (!changedLines.length) {
      return;
    }

    const tooltip = document.createElement('div');

    tooltip.setAttribute('data-testid', 'rancher-ai-ui-yaml-change-tooltip');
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

    const showTooltipForLine = (lineEl: HTMLElement) => {
      const reason = lineEl.getAttribute(REASON_ATTR);

      if (!reason) {
        hideTooltip();

        return;
      }

      tooltipText.textContent = reason;
      tooltip.style.display = 'inline-flex';

      const rect = lineEl.getBoundingClientRect();
      const tipRect = tooltip.getBoundingClientRect();
      const top = rect.top - tipRect.height - 6 >= 8 ? rect.top - tipRect.height - 6 : rect.bottom + 6;
      const left = Math.min(Math.max(8, rect.left + 12), window.innerWidth - tipRect.width - 8);

      tooltip.style.top = `${ Math.round(top) }px`;
      tooltip.style.left = `${ Math.round(left) }px`;
    };

    const clearHighlights = () => {
      cmEditor.querySelectorAll<HTMLElement>(`.cm-line[${ HIGHLIGHT_ATTR }]`).forEach((el) => {
        el.removeAttribute(HIGHLIGHT_ATTR);
        el.removeAttribute(REASON_ATTR);
        el.style.backgroundColor = '';
        el.style.boxShadow = '';
      });
    };

    const applyHighlights = () => {
      clearHighlights();

      const doc = view.state.doc;

      for (const lineNum of changedLines) {
        if (lineNum < 1 || lineNum > doc.lines) {
          continue;
        }

        try {
          const line = doc.line(lineNum);
          const { node } = view.domAtPos(line.from);
          const el = node instanceof HTMLElement ? node : node.parentElement;
          const lineEl = el?.closest<HTMLElement>('.cm-line');

          if (lineEl) {
            const reason = resolveLineReason(line.text, reasons, fallbackReason);

            lineEl.setAttribute(HIGHLIGHT_ATTR, 'true');
            lineEl.setAttribute(REASON_ATTR, reason);
            lineEl.style.backgroundColor = 'color-mix(in srgb, var(--primary) 18%, transparent)';
            lineEl.style.boxShadow = 'inset 3px 0 0 var(--primary)';
          }
        } catch {
          // Line may be outside the currently rendered viewport
        }
      }
    };

    const scroller = cmEditor.querySelector<HTMLElement>('.cm-scroller');
    const content = cmEditor.querySelector<HTMLElement>('.cm-content');
    const onScroll = () => {
      hideTooltip();
      requestAnimationFrame(applyHighlights);
    };
    const onMouseMove = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const lineEl = target?.closest<HTMLElement>(`.cm-line[${ HIGHLIGHT_ATTR }]`);

      if (lineEl) {
        showTooltipForLine(lineEl);
      } else {
        hideTooltip();
      }
    };

    const cleanup = () => {
      hideTooltip();
      tooltip.remove();
      clearHighlights();
      scroller?.removeEventListener('scroll', onScroll);
      content?.removeEventListener('mousemove', onMouseMove);
      content?.removeEventListener('mouseleave', hideTooltip);
      content?.removeEventListener('beforeinput', cleanup);
      this.highlightCleanups.delete(cmEditor);
    };

    scroller?.addEventListener('scroll', onScroll, { passive: true });
    content?.addEventListener('mousemove', onMouseMove);
    content?.addEventListener('mouseleave', hideTooltip);
    content?.addEventListener('beforeinput', cleanup, { once: true });
    this.highlightCleanups.set(cmEditor, cleanup);

    requestAnimationFrame(() => {
      applyHighlights();
      setTimeout(applyHighlights, 120);
    });
  }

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

  private attachButtons(store: Store<any>) {
    const containers = document.querySelectorAll<HTMLElement>(YAML_EDITOR_SELECTOR);

    containers.forEach((container) => {
      if (container.closest(CHAT_CONTAINER_SELECTOR)) {
        return;
      }

      if (container.querySelector(`[data-testid="${ BUTTON_TEST_ID }"]`)) {
        return;
      }

      const cmEditor = container.querySelector<HTMLElement>('.cm-editor');

      if (!cmEditor) {
        return;
      }

      const view = EditorView.findFromDOM(cmEditor);

      if (!view || view.state.readOnly) {
        return;
      }

      const button = this.createButton(store, container, cmEditor);

      container.appendChild(button);
    });
  }

  private createButton(store: Store<any>, container: HTMLElement, cmEditor: HTMLElement): HTMLButtonElement {
    const { t } = useI18n(store);
    const height = 24;

    const button = document.createElement('button');

    const getLabels = (mode: YamlAutofillMode) => (mode === 'fix' ? {
      idle:    t('ai.yamlAutofill.fixLabel', {}, true),
      loading: t('ai.yamlAutofill.fixing', {}, true),
      tooltip: t('ai.yamlAutofill.fixTooltip', {}, true),
    } : {
      idle:    t('ai.yamlAutofill.label', {}, true),
      loading: t('ai.yamlAutofill.loading', {}, true),
      tooltip: t('ai.yamlAutofill.tooltip', {}, true),
    });

    const initialLabels = getLabels(detectEditorMode(store).mode);

    button.type = 'button';
    button.setAttribute('data-testid', BUTTON_TEST_ID);
    button.title = initialLabels.tooltip;

    button.style.position = 'fixed';
    button.style.zIndex = '20';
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

    let isLoading = false;
    let isEditorHovered = container.matches(':hover');
    let isEditorFocused = container.contains(document.activeElement);

    const updateVisibility = () => {
      const visible = isEditorHovered || isEditorFocused || isLoading;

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
      if (!container.isConnected) {
        cleanupPosition();

        return;
      }

      const rect = container.getBoundingClientRect();
      const header = document.querySelector<HTMLElement>('header.header, header');
      const headerBottom = header ? header.getBoundingClientRect().bottom : 55;
      const minTop = Math.max(rect.top + 8, headerBottom + 8);
      const maxTop = rect.bottom - height - 8;

      if (maxTop < minTop || rect.width <= 0 || rect.height <= 0) {
        button.style.visibility = 'hidden';

        return;
      }

      button.style.visibility = 'visible';
      button.style.top = `${ Math.round(minTop) }px`;
      button.style.right = `${ Math.round(Math.max(12, window.innerWidth - rect.right + 12)) }px`;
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
      resizeObserver.observe(container);
    }

    container.addEventListener('mouseenter', () => {
      isEditorHovered = true;
      updateVisibility();
    });

    container.addEventListener('mouseleave', () => {
      isEditorHovered = false;
      updateVisibility();
    });

    container.addEventListener('focusin', () => {
      isEditorFocused = true;
      updateVisibility();
    });

    container.addEventListener('focusout', (e) => {
      if (!container.contains(e.relatedTarget as Node)) {
        isEditorFocused = false;
        updateVisibility();
      }
    });

    const refreshModeLabels = () => {
      if (isLoading) {
        return;
      }

      const labels = getLabels(detectEditorMode(store).mode);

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

      const view = EditorView.findFromDOM(cmEditor);

      if (!view || view.state.readOnly) {
        return;
      }

      const { mode, status, isCreate } = detectEditorMode(store);
      const currentYaml = view.state.doc.toString();
      const context = store.getters[`${ PRODUCT_NAME }/context/all`] || [];
      const wsUrl = `wss://${ window.location.host }/api/v1/namespaces/${ AGENT_NAMESPACE }/services/http:${ AGENT_NAME }:80/proxy/${ AGENT_WS_API_PATH }`;
      const apiBase = `/api/v1/namespaces/${ AGENT_NAMESPACE }/services/http:${ AGENT_NAME }:80/proxy/${ AGENT_REST_API_PATH }`;

      setLoading(true, mode);

      try {
        const originalYaml = !isCreate ? (await fetchOriginalResourceYaml(store)) || '' : '';
        const prompt = buildYamlAutofillPrompt(currentYaml, {
          mode,
          status,
          isCreate,
          originalYaml,
        });

        const { yaml, reasons } = await requestYamlAutofillWithReasons({
          prompt,
          context,
          wsUrl,
          deleteChatUrl: (chatId) => `${ apiBase }/chats/${ chatId }`,
        });

        const latestView = EditorView.findFromDOM(cmEditor);

        if (latestView && !latestView.state.readOnly) {
          const changedLines = !isCreate ? computeChangedLineNumbers(currentYaml, yaml) : [];

          latestView.dispatch({
            changes: {
              from:   0,
              to:     latestView.state.doc.length,
              insert: yaml,
            },
          });

          if (changedLines.length) {
            const firstLineNum = Math.min(changedLines[0], latestView.state.doc.lines);
            const firstLine = latestView.state.doc.line(firstLineNum);

            latestView.dispatch({
              selection:      {
                anchor: firstLine.from,
                head:   firstLine.to,
              },
              scrollIntoView: true,
            });

            this.highlightChangedLines(
              cmEditor,
              latestView,
              changedLines,
              reasons,
              t('ai.yamlAutofill.defaultChangeReason', {}, true)
            );
          }
        }
      } catch (err: any) {
        warn('Failed to auto-fill YAML with Liz:', err);
        store.dispatch('growl/error', {
          title:   t('ai.yamlAutofill.errorTitle', {}, true),
          message: err?.message || t('ai.yamlAutofill.errorMessage', {}, true),
        }, { root: true }).catch(() => {});
      } finally {
        setLoading(false, mode);
      }
    });

    return button;
  }
}

export default new YamlAutofillHandler();
