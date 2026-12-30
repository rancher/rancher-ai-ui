<script setup lang="ts">
import { computed, ref, type PropType } from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import { elapsedTime } from '@shell/utils/time';
import RcButton from '@components/RcButton/RcButton.vue';
import { Agent, ChatEvent, ChatEventType } from '../../types';

/**
 * A step of the work on a request: a row with its details below, collapsed at first.
 */

const ICONS = {
  [ChatEventType.Agent]:    'icon-ai',
  [ChatEventType.Tool]:     'icon-terminal',
  [ChatEventType.UITools]:  'icon-application',
  [ChatEventType.Thinking]: 'icon-thinking-process',
};

const store = useStore();
const { t } = useI18n(store);

const props = defineProps({
  event: {
    type:     Object as PropType<ChatEvent>,
    required: true,
  },
  agents: {
    type:    Array as PropType<Agent[]>,
    default: () => [],
  },
  messageCompleted: {
    type:    Boolean,
    default: false,
  },
});

const expanded = ref(false);

const title = computed(() => {
  if (props.event.type === ChatEventType.UITools) {
    return t('ai.chatEvent.uiTools');
  }

  if (props.event.type === ChatEventType.Thinking) {
    return t('ai.chatEvent.thinking');
  }

  return props.agents.find((a) => a.name === props.event.name)?.displayName || props.event.name;
});

const duration = computed(() => {
  const ms = props.event.durationMs;

  if (ms === undefined) {
    return '';
  }

  return ms < 1000 ? `${ ms }ms` : elapsedTime(Math.round(ms / 1000)).label;
});

// The end of an event can be missing: nothing runs anymore once it is interrupted or the message is completed
const isRunning = computed(() => !duration.value && !props.event.interrupted && !props.messageCompleted);

const details = computed(() => [
  {
    key:   'query',
    value: props.event.query,
  },
  {
    key:   'thoughts',
    value: props.event.thoughts?.trim(),
  },
  {
    key:   'startedAt',
    value: new Date(props.event.startedAt).toLocaleTimeString(),
  },
  {
    key:   'tokens',
    value: props.event.tokens?.toLocaleString(),
  },
].filter(({ value }) => value));
</script>

<template>
  <div
    class="chat-event"
    :data-testid="`rancher-ai-ui-chat-event-${ props.event.id }`"
  >
    <RcButton
      size="small"
      variant="ghost"
      class="chat-event-toggle"
      :aria-expanded="expanded"
      data-testid="rancher-ai-ui-chat-event-toggle"
      @click="expanded = !expanded"
    >
      <i
        :class="['icon', ICONS[props.event.type]]"
        aria-hidden="true"
        data-testid="rancher-ai-ui-chat-event-icon"
      />
      <span
        class="chat-event-title"
        data-testid="rancher-ai-ui-chat-event-title"
      >{{ title }}</span>
      <span
        v-if="props.event.tool"
        class="chat-event-tool text-deemphasized"
        data-testid="rancher-ai-ui-chat-event-tool"
      >{{ props.event.tool }}</span>
      <i
        v-if="isRunning"
        class="icon icon-spinner icon-spin"
        role="img"
        :aria-label="t('ai.chatEvent.running')"
        data-testid="rancher-ai-ui-chat-event-running"
      />
      <span
        v-if="duration"
        class="text-deemphasized"
        data-testid="rancher-ai-ui-chat-event-duration"
      >{{ duration }}</span>
      <i
        :class="['icon', expanded ? 'icon-chevron-down' : 'icon-chevron-right']"
        aria-hidden="true"
      />
    </RcButton>
    <dl
      v-if="expanded"
      class="chat-event-details"
      data-testid="rancher-ai-ui-chat-event-details"
    >
      <template
        v-for="{ key, value } in details"
        :key="key"
      >
        <dt class="text-deemphasized">
          {{ t(`ai.chatEvent.${ key }`) }}
        </dt>
        <dd :data-testid="`rancher-ai-ui-chat-event-${ key }`">
          {{ value }}
        </dd>
      </template>
    </dl>
  </div>
</template>

<style lang="scss" scoped>
.chat-event {
  padding-left: 4px;

  .chat-event-toggle {
    --rc-button-padding: 0;

    max-width: 100%;
    color: var(--body-text);
  }
}

.chat-event-title,
.chat-event-tool {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat-event-details {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 12px;
  margin: 4px 0 0 22px;
  font-size: 12px;

  dd {
    margin: 0;
    overflow-wrap: anywhere;
    white-space: pre-line;
  }
}
</style>
