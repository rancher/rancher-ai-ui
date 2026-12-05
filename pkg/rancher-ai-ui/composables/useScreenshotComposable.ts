import { ref, onBeforeUnmount } from 'vue';
import { useStore } from 'vuex';
import { escapeHtml } from '@shell/utils/string';
import { PRODUCT_NAME } from '../product';
import { ContextTag } from '../types';
import { AreaSelector } from '../handlers/screenshot';
import { buildScreenshotContext, extractScreenshotMetadata } from '../utils/screenshot';

// The chat panel is never part of a screenshot
export const SCREENSHOT_EXCLUDE = ['[data-testid="rancher-ai-ui-chat-container"]'];

const isSelecting = ref(false);
let selector: AreaSelector | null = null;

/**
 * Composable for selecting an area of the Rancher UI (a "screenshot")
 * and adding its metadata to the chat context.
 */
export function useScreenshotComposable(options: { onSelect?: () => void } = {}) {
  const store = useStore();

  function addScreenshot(el: Element) {
    const t = store.getters['i18n/t'];
    const metadata = extractScreenshotMetadata(el);
    // The tooltip shows exactly the data sent to the AI agent
    const context = buildScreenshotContext(
      metadata,
      t('ai.screenshot.label'),
      escapeHtml(JSON.stringify(metadata, null, 2)).replace(/\n/g, '<br>')
    );

    // Only one screenshot at a time: a new selection replaces the previous one
    store.commit(`${ PRODUCT_NAME }/context/remove`, ContextTag.SCREENSHOT);
    store.commit(`${ PRODUCT_NAME }/context/add`, context);
  }

  function stopSelection() {
    selector?.destroy();
    selector = null;
    isSelecting.value = false;
  }

  function startSelection() {
    stopSelection();

    selector = new AreaSelector({
      exclude:  SCREENSHOT_EXCLUDE,
      onSelect: (el: Element) => {
        addScreenshot(el);
        stopSelection();
        options.onSelect?.();
      },
      onCancel: stopSelection,
    });

    selector.start();
    isSelecting.value = true;
  }

  function toggleSelection() {
    if (isSelecting.value) {
      stopSelection();
    } else {
      startSelection();
    }
  }

  onBeforeUnmount(stopSelection);

  return {
    isSelecting,
    startSelection,
    stopSelection,
    toggleSelection,
  };
}
