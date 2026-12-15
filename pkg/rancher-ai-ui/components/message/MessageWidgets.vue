<script setup lang="ts">
import { computed, type PropType } from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import { useExtensionManager } from '@shell/apis';
import Banner from '@components/Banner/Banner.vue';
import { ToolCall } from '../../types';
import { listRegisteredWidgets, parseRuntimeView, resolveRuntimeWidgets } from '../../utils/widgets';

const INLINE_GAP = 12;

const store = useStore();
const { t } = useI18n(store);
const extensionManager = useExtensionManager();

const props = defineProps({
  tools: {
    type:    Array as PropType<ToolCall[]>,
    default: () => [],
  },
});

const registeredWidgets = computed<string[]>(() => listRegisteredWidgets(extensionManager));

const views = computed(() => props.tools
  .map((tool, index) => {
    const view = parseRuntimeView(tool?.input?.view, tool?.input?.cluster || '');

    return {
      key:   `${ tool.toolName }-${ index }`,
      nodes: resolveRuntimeWidgets(view.widgets, extensionManager, registeredWidgets.value),
    };
  })
  .filter((entry) => entry.nodes.length > 0));
</script>

<template>
  <div
    v-if="views.length"
    class="message-widgets"
    data-testid="rancher-ai-ui-chat-message-widgets"
  >
    <Banner
      v-if="!registeredWidgets.length"
      color="warning"
      data-testid="rancher-ai-ui-chat-message-widgets-missing-extension"
      :label="t('ai.staging.widgets-dashboard.missingExtension', {}, true)"
    />
    <template v-else>
      <div
        v-for="entry in views"
        :key="entry.key"
        class="message-widgets-grid"
        :style="{ gap: `${ INLINE_GAP }px` }"
      >
        <div
          v-for="node in entry.nodes"
          :key="node.id"
          class="message-widgets-cell"
          :data-testid="`rancher-ai-ui-chat-message-widget-${ node.widget.kind }`"
        >
          <component
            :is="node.component"
            v-if="node.component"
            :widget="node.widget"
            :node-id="node.id"
            :gap="INLINE_GAP"
          />
          <Banner
            v-else
            color="warning"
            :label="t('ai.staging.widgets-dashboard.unknownWidget', { kind: node.widget.kind }, true)"
          />
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped lang="scss">
.message-widgets {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  margin-top: 16px;
}

.message-widgets-grid {
  display: flex;
  flex-direction: column;
  width: 100%;
  min-width: 0;
  max-width: 100%;
}

.message-widgets-cell {
  width: 100%;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;

  :deep(*) {
    max-width: 100%;
    box-sizing: border-box;
  }

  :deep(table) {
    width: 100%;
    table-layout: fixed;
  }

  :deep(th),
  :deep(td) {
    overflow: hidden;
    text-overflow: ellipsis;
    word-break: break-word;
  }
}
</style>
