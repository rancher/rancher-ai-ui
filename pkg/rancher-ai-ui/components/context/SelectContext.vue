<script setup lang="ts">
import { computed, ref, watch, type PropType } from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import { Context } from '../../types';
import { contextLabel } from '../../utils/context';
import ContextTag from './ContextTag.vue';
import {
  RcDropdown,
  RcDropdownTrigger,
  RcDropdownItem,
} from '@components/RcDropdown';
import RcButton from '@components/RcButton/RcButton.vue';

function _id(item: Context) {
  return `${ item.tag }_${ item.value }`;
}

function sameItems(a: Context[], b: Context[]): boolean {
  return a.length === b.length && a.every((item, idx) => _id(item) === _id(b[idx]));
}

const store = useStore();
const { t } = useI18n(store);

const props = defineProps({
  options: {
    type: Array as PropType<Context[]>,
    default() {
      return [];
    },
  },
  manual: {
    type: Array as PropType<Context[]>,
    default() {
      return [];
    },
  },
  disabled: {
    type:    Boolean,
    default: false,
  },
});

const selectedProvided = ref<Context[]>([]);
const isOpen = ref(false);

const emit = defineEmits(['update', 'remove:manual', 'reset']);

const selected = computed<Context[]>(() => [
  ...selectedProvided.value,
  ...props.manual,
]);

const hasContext = computed(() => props.options.length > 0 || props.manual.length > 0);

const showReset = computed(() => selectedProvided.value.length !== props.options.length || props.manual.length > 0);

watch(() => props.options, (newVal, oldVal) => {
  if (oldVal && sameItems(newVal, oldVal)) {
    return;
  }

  selectedProvided.value = [...newVal];
}, { immediate: true });

watch(selected, (newVal) => {
  emit('update', newVal);
}, { immediate: true });

function showRemoveIcon(item: Context) {
  return !!selectedProvided.value.find((i) => _id(i) === _id(item));
}

function toggleItem(item: Context) {
  if (selectedProvided.value.find((i) => _id(i) === _id(item))) {
    removeItem(item);
  } else {
    addItem(item);
  }
}

function addItem(item: Context) {
  if (selectedProvided.value.find((i) => _id(i) === _id(item))) {
    return;
  }

  selectedProvided.value = [...selectedProvided.value, item];
}

function removeItem(item: Context) {
  selectedProvided.value = selectedProvided.value.filter((i) => _id(i) !== _id(item));
}

function reset() {
  selectedProvided.value = [...props.options];
  emit('reset');
}
</script>

<template>
  <div
    v-if="hasContext"
    class="context-select"
  >
    <div
      v-if="props.options.length > 0"
      class="context-dropdown"
    >
      <rc-dropdown
        placement="top-end"
        @update:open="isOpen = $event"
      >
        <rc-dropdown-trigger
          variant="ghost"
          small
          class="context-trigger"
          :disabled="props.disabled"
        >
          <span
            class="context-trigger-text"
            :class="{ 'ml-5': props.disabled }"
          >
            {{ t('ai.context.add') }}
          </span>
        </rc-dropdown-trigger>
        <template #dropdownCollection>
          <rc-dropdown-item
            v-for="(opt, i) in props.options"
            :key="i"
            v-clean-tooltip="opt.description"
            :data-testid="`rancher-ai-ui-context-dropdown-item-${ opt.valueLabel || opt.value }`"
            @click="toggleItem(opt)"
          >
            {{ opt.tag }}:{{ contextLabel(opt) }}
            <i
              v-if="showRemoveIcon(opt)"
              class="icon icon-close"
            />
            <template
              #before
            >
              <i
                v-if="opt.icon"
                class="icon"
                :class="opt.icon"
              />
            </template>
          </rc-dropdown-item>
        </template>
      </rc-dropdown>
    </div>
    <div class="tags">
      <ContextTag
        v-for="(item, index) in selectedProvided"
        :key="`provided-${ index }`"
        :item="item"
        @remove="removeItem(item)"
      />
      <ContextTag
        v-for="(item, index) in props.manual"
        :key="`manual-${ index }`"
        :item="item"
        type="manual"
        @remove="emit('remove:manual', item)"
      />
    </div>
    <div
      v-if="showReset"
      class="context-reset"
    >
      <RcButton
        small
        variant="tertiary"
        @click="reset"
      >
        <i class="icon icon-refresh mr-5" />
        {{ t('ai.context.reset') }}
      </RcButton>
    </div>
  </div>
  <span
    v-else
    class="text-muted no-context"
  >
    {{ t('ai.context.none') }}
  </span>
</template>

<style lang="scss" scoped>
.context-trigger {
  display: flex;
  gap: 4px;
  min-height: 24px;
}

.context-trigger-text {
  margin-right: 4px;
}

.context-select {
  display: flex;
  flex-wrap: wrap;
  max-width: 100%;
  align-items: center;
  gap: 8px;
  color: var(--active);
}

.context-reset {
  height: 28px;
  .btn {
    height: 28px;
    min-height: 28px;;
  }
}

.no-context {
  margin: 7px 0 7px 0;
}

.tags {
  display: flex;
  flex-wrap: wrap;
  max-width: 100%;
  align-items: center;
  gap: 8px;
  color: var(--active);
}

.icon-pin-outlined {
  color: var(--active);
}
</style>
