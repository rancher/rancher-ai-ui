import { ref, onBeforeUnmount } from 'vue';
import { useStore } from 'vuex';
import { escapeHtml } from '@shell/utils/string';
import { PRODUCT_NAME } from '../product';
import { ContextTag } from '../types';
import { AreaSelector } from '../handlers/snapshot';
import { buildSnapshotContext, extractSnapshotMetadata } from '../utils/snapshot';

// The chat panel is never part of a snapshot
export const SNAPSHOT_EXCLUDE = ['[data-testid="rancher-ai-ui-chat-container"]'];

const isSelecting = ref(false);
let selector: AreaSelector | null = null;

/**
 * Composable for selecting an area of the Rancher UI (a "snapshot")
 * and adding its metadata to the chat context.
 */
export function useSnapshotComposable(options: { onSelect?: () => void } = {}) {
  const store = useStore();

  function addSnapshot(el: Element) {
    const t = store.getters['i18n/t'];
    const metadata = extractSnapshotMetadata(el);
    // The tooltip shows exactly the data sent to the AI agent
    const context = buildSnapshotContext(
      metadata,
      t('ai.snapshot.label'),
      escapeHtml(JSON.stringify(metadata, null, 2)).replace(/\n/g, '<br>')
    );

    // Only one snapshot at a time: a new selection replaces the previous one
    store.commit(`${ PRODUCT_NAME }/context/remove`, ContextTag.SNAPSHOT);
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
      exclude:  SNAPSHOT_EXCLUDE,
      onSelect: (el: Element) => {
        addSnapshot(el);
        stopSelection();
        options.onSelect?.();
      },
      onCancel: stopSelection,
    });

    selector.start();
    isSelecting.value = true;
  }

  onBeforeUnmount(stopSelection);

  return {
    isSelecting,
    startSelection,
    stopSelection,
  };
}
