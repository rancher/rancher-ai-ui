<script setup lang="ts">
import { Context } from '../../types';
import { contextLabel, contextTooltip } from '../../utils/context';

const MANUAL_TAG_STYLE: 'pill-outlined' | 'accent-dashed' = 'pill-outlined';

type Props = {
  item?: Partial<Context>;
  removeEnabled?: boolean;
  type?: 'default' | 'user' | 'manual';
}

const props = withDefaults(defineProps<Props>(), {
  item: () => ({
    tag:   '',
    value: null,
  }),
  removeEnabled: true,
  type:          'default',
});

const emit = defineEmits(['remove']);
</script>

<template>
  <div
    v-clean-tooltip="contextTooltip(props.item)"
    class="vs__selected tag"
    :class="{
      'user-context': props.type === 'user',
      [`manual-context manual-context--${ MANUAL_TAG_STYLE }`]: props.type === 'manual',
    }"
  >
    <div
      class="tag-content"
      :data-testid="`rancher-ai-ui-context-tag-${ props.item.valueLabel || props.item.value }`"
    >
      <span>
        {{ contextLabel(props.item) }}
      </span>
    </div>
    <button
      v-if="props.removeEnabled"
      type="button"
      class="vs__deselect"
      @click="emit('remove', props.item)"
    />
  </div>
</template>

<style lang='scss' scoped>
.tag {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8px;
  height: 24px;
  min-width: fit-content;
  line-height: 1;
  margin-right: 0;
  margin-left: 0;
  padding: 0 8px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  border-radius: 4px;

  .tag-content {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    line-height: normal;
  }

  .tag-icon {
    display: inline-flex;
    align-items: center;
    font-size: 0.85em;
    line-height: normal;
  }

  .vs__deselect {
    display: inline-flex;
    align-items: center;
    margin: 0;
  }
}

.vs__selected {
  line-height: 2px;
  border: none;
  color: var(--active);
}

// Option 1: Rounded pill with primary accent border & subtle tint
.manual-context--pill-outlined {
  border-radius: 999px;
  padding: 0 10px;
  background-color: color-mix(in srgb, var(--primary) 12%, transparent);
  // border: 1px solid var(--primary);
  color: var(--primary);

  .vs__deselect {
    color: var(--primary);
    fill: currentColor;
  }
}

// Option 2: Dashed-border chip with info accent tint
.manual-context--accent-dashed {
  border-radius: 4px;
  background-color: color-mix(in srgb, var(--info, var(--primary)) 14%, transparent);
  // border: 1px dashed var(--info, var(--primary));
  color: var(--info, var(--primary));
  font-weight: 500;

  .vs__deselect {
    color: var(--info, var(--primary));
    fill: currentColor;
  }
}

.user-context {
  background-color: transparent;
  color: #9fabc6;
  height: 16px;
  font-size: 0.75rem;
  border: 1px solid #9fabc6;
  border-radius: 4px;
  margin: 0;
  cursor: default;
  word-break: break-word;
  white-space: pre-line;
}

</style>
