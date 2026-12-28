import { ref, computed, onBeforeUnmount } from 'vue';
import { useStore } from 'vuex';
import type { Context } from '../types';

/**
 * Composable for managing the AI context state.
 * @returns Composable for managing the AI context state.
 */
export function useContextComposable() {
  const store = useStore();

  const context = computed<Context[]>(() => store.getters['rancher-ai-ui/context/all'] || []);
  const providedContext = computed<Context[]>(() => store.getters['rancher-ai-ui/context/provided'] || []);
  const manualContext = computed<Context[]>(() => store.getters['rancher-ai-ui/context/manual'] || []);

  const selectedContext = ref<Context[]>([]);

  function selectContext(context: Context[]) {
    selectedContext.value = context;
  }

  function removeManualContext(item: Context) {
    store.commit('rancher-ai-ui/context/remove', item.tag);
  }

  function resetManualContext() {
    store.commit('rancher-ai-ui/context/reset');
  }

  onBeforeUnmount(() => {
    store.commit('rancher-ai-ui/context/reset');
  });

  return {
    context,
    providedContext,
    manualContext,
    selectContext,
    selectedContext,
    removeManualContext,
    resetManualContext,
  };
}
