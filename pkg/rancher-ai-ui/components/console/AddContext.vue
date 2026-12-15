<script setup lang="ts">
import { ref, type PropType } from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import {
  RcDropdown,
  RcDropdownTrigger,
  RcDropdownItem,
} from '@components/RcDropdown';
import { AddContextOption } from '../../types';

const store = useStore();
const { t } = useI18n(store);

const props = defineProps({
  options: {
    type: Array as PropType<AddContextOption[]>,
    default() {
      return [];
    },
  },
  disabled: {
    type:    Boolean,
    default: false,
  },
  active: {
    type:    Boolean,
    default: false,
  },
});

const emit = defineEmits(['select', 'open']);

const isOpen = ref(false);

function onOpen(open: boolean) {
  isOpen.value = open;

  if (open) {
    emit('open');
  }
}
</script>

<template>
  <div
    class="add-context-container"
    data-testid="rancher-ai-ui-chat-console-add-context-container"
  >
    <rc-dropdown
      placement="top-start"
      :aria-label="t('ai.console.addContext.label')"
      @update:open="onOpen"
    >
      <rc-dropdown-trigger
        v-clean-tooltip="t('ai.console.addContext.label')"
        variant="ghost"
        class="add-context-button"
        :class="{ active: props.active || isOpen }"
        data-testid="rancher-ai-ui-chat-console-add-context"
        :aria-label="t('ai.console.addContext.label')"
        :disabled="props.disabled"
      >
        <i class="icon icon-plus" />
      </rc-dropdown-trigger>
      <template #dropdownCollection>
        <rc-dropdown-item
          v-for="opt in props.options"
          :key="opt.id"
          class="add-context-option"
          :data-testid="`rancher-ai-ui-chat-console-add-context-${ opt.id }`"
          :disabled="opt.disabled || props.disabled"
          @click="emit('select', opt.id)"
        >
          <i :class="['icon', opt.icon]" />
          <span>{{ opt.label }}</span>
        </rc-dropdown-item>
      </template>
    </rc-dropdown>
  </div>
</template>

<style lang="scss" scoped>
.add-context-container {
  display: flex;
  align-items: center;
}

.add-context-button {
  height: 32px !important;
  width: 32px !important;
  min-width: 32px !important;
  min-height: 32px !important;
  padding: 0 !important;
  display: flex !important;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  color: var(--active);

  &:hover:not(:disabled),
  &.active,
  &[aria-expanded="true"] {
    background-color: var(--accent-btn);
  }
}

.add-context-option {
  display: flex;
  align-items: center;
  gap: 8px;

  .icon {
    color: var(--active);
  }
}
</style>
