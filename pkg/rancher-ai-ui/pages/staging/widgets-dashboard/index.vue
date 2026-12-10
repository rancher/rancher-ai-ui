<script setup lang="ts">
import { computed } from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import { useExtensionManager } from '@shell/apis';
import RcButton from '@components/RcButton/RcButton.vue';
import Banner from '@components/Banner/Banner.vue';
import { WIDGET_COMPONENT_PREFIX, parseRuntimeView } from '../../../utils/widgets';

interface StagingData {
  /** The view as the show-widgets tool received it: JSON string, view object or widget list. */
  view: unknown;
  cluster?: string;
  title?: string;
}

const GAP = 20;

const store = useStore();
const { t } = useI18n(store);
const extensionManager = useExtensionManager();

const props = defineProps({
  value: {
    type:    Object as () => StagingData | null,
    default: null,
  },
});

const emit = defineEmits(['close']);

const view = computed(() => parseRuntimeView(props.value?.view, props.value?.cluster || ''));

const title = computed(() => props.value?.title || view.value.name || t('ai.staging.widgets-dashboard.title', {}, true));

/** The widgets Configurable Views registered; none means the extension is not installed. */
const registeredWidgets = computed<string[]>(() => (extensionManager?.listDynamic?.('component') || []).filter((name: string) => name.startsWith(WIDGET_COMPONENT_PREFIX)));

const nodes = computed(() => view.value.widgets.map((node) => {
  const name = `${ WIDGET_COMPONENT_PREFIX }${ node.widget.kind }`;

  return {
    ...node,
    component: registeredWidgets.value.includes(name) ? extensionManager.getDynamic('component', name) : null,
  };
}));
</script>

<template>
  <div
    class="staging-widgets-dashboard"
    data-testid="rancher-ai-ui-staging-widgets-dashboard"
  >
    <div class="staging-widgets-dashboard-header">
      <div class="staging-widgets-dashboard-title">
        <h1>{{ title }}</h1>
        <p
          v-if="view.cluster"
          class="cluster-label"
        >
          {{ t('ai.staging.widgets-dashboard.cluster', { cluster: view.cluster }, true) }}
        </p>
      </div>
      <RcButton
        variant="secondary"
        data-testid="rancher-ai-ui-staging-widgets-dashboard-close-button"
        @click="emit('close')"
      >
        {{ t('ai.staging.widgets-dashboard.close', {}, true) }}
      </RcButton>
    </div>

    <Banner
      v-if="!registeredWidgets.length"
      color="warning"
      data-testid="rancher-ai-ui-staging-widgets-dashboard-missing-extension"
      :label="t('ai.staging.widgets-dashboard.missingExtension', {}, true)"
    />
    <Banner
      v-else-if="!nodes.length"
      color="info"
      data-testid="rancher-ai-ui-staging-widgets-dashboard-empty"
      :label="t('ai.staging.widgets-dashboard.empty', {}, true)"
    />
    <div
      v-else
      class="staging-widgets-dashboard-grid"
      :style="{ gap: `${ GAP }px` }"
    >
      <div
        v-for="node in nodes"
        :key="node.id"
        class="staging-widgets-dashboard-cell"
        :style="{ gridColumn: `span ${ node.colSpan }` }"
        :data-testid="`rancher-ai-ui-staging-widgets-dashboard-widget-${ node.widget.kind }`"
      >
        <component
          :is="node.component"
          v-if="node.component"
          :widget="node.widget"
          :node-id="node.id"
          :gap="GAP"
        />
        <Banner
          v-else
          color="warning"
          :label="t('ai.staging.widgets-dashboard.unknownWidget', { kind: node.widget.kind }, true)"
        />
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.staging-widgets-dashboard {
  display: flex;
  flex-direction: column;
  min-height: 100%;
  padding: 20px;
  background: var(--body-bg);
}

.staging-widgets-dashboard-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--border);
}

.staging-widgets-dashboard-title {
  h1 {
    margin: 0;
    font-size: 24px;
    font-weight: 600;
  }

  .cluster-label {
    margin: 8px 0 0 0;
    color: var(--text-secondary);
    font-size: 14px;
  }
}

.staging-widgets-dashboard-grid {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
}

.staging-widgets-dashboard-cell {
  min-width: 0;
}

// Side by side only where there is room for it.
@media (max-width: 1000px) {
  .staging-widgets-dashboard-cell {
    grid-column: span 12 !important;
  }
}
</style>
