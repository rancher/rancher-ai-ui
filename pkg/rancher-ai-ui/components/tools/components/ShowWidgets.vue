<script setup lang="ts">
import { computed, type PropType } from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import RcButton from '@components/RcButton/RcButton.vue';
import { Message, ToolCall } from '../../../types';
import { ComponentName } from '../../../pages/staging/types';
import { useStagingComposable } from '../../../composables/useStagingComposable';
import { parseRuntimeView } from '../../../utils/widgets';

const store = useStore();
const { t } = useI18n(store);

const props = defineProps({
  tool: {
    type:    Object as PropType<ToolCall>,
    default: () => {},
  },
  message: {
    type:    Object as PropType<Message>,
    default: () => ({} as Message),
  },
  label: {
    type:    String,
    default: '',
  },
  disabled: {
    type:    Boolean,
    default: false,
  },
});

const { open: openStaging } = useStagingComposable();

const view = computed(() => parseRuntimeView(props.tool?.input?.view, props.tool?.input?.cluster || ''));

const isValidInput = computed(() => view.value.widgets.length > 0);

const title = computed(() => props.tool?.input?.title || view.value.name || '');

const label = computed(() => props.label || t('ai.tools.show-widgets.name', { title: title.value || null }, true));

const tooltip = computed(() => t('ai.tools.show-widgets.tooltip', {
  count:   view.value.widgets.length,
  cluster: view.value.cluster || null,
}, true));

function navigateToStaging() {
  if (props.disabled || !isValidInput.value) {
    return;
  }

  openStaging({
    component: { name: ComponentName.WIDGETS_DASHBOARD },
    data:      {
      view:    props.tool.input.view,
      cluster: view.value.cluster,
      title:   title.value,
    },
  });
}
</script>

<template>
  <div v-if="isValidInput">
    <slot
      :navigate="navigateToStaging"
      :tool="tool"
      :message="message"
    >
      <RcButton
        small
        variant="tertiary"
        data-testid="rancher-ai-ui-tool-show-widgets"
        :disabled="props.disabled"
        @click="navigateToStaging"
      >
        <div class="show-widgets-tool-label">
          <i class="icon icon-dashboard" />
          <span
            v-clean-tooltip="tooltip"
            class="show-widgets-tool-label-text"
          >
            {{ label }}
          </span>
        </div>
      </RcButton>
    </slot>
  </div>
</template>

<style scoped lang="scss">
.rc-button.variant-tertiary {
  background: transparent;
}

.show-widgets-tool-label {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8px;

  &-text {
    word-break: break-word;
    white-space: pre-line;
  }
}
</style>
