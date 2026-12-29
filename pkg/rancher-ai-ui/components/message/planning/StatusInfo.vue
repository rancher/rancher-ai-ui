<script setup lang="ts">
import {
  computed, type PropType, ref, watch, onBeforeUnmount
} from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import { StateColor } from '@shell/utils/style';
import StatusBar from '@shell/components/Resource/Detail/StatusBar.vue';
import RcButton from '@components/RcButton/RcButton.vue';
import { Agent, MessagePlanning, MessagePlanningStatus } from '../../../types';
import ContextTag from '../../context/ContextTag.vue';

const STATUS_ICON: Record<MessagePlanningStatus, string> = {
  [MessagePlanningStatus.Pending]:       'icon-spinner',
  [MessagePlanningStatus.InProgress]:    'icon-chevron-right',
  [MessagePlanningStatus.Completed]:     'icon-checkmark',
  [MessagePlanningStatus.Canceling]:     'icon-close',
  [MessagePlanningStatus.Canceled]:      'icon-close',
  [MessagePlanningStatus.Failed]:        'icon-error',
  [MessagePlanningStatus.NotApplicable]: 'icon-minus',
};

const store = useStore();
const { t } = useI18n(store);

const props = defineProps({
  value: {
    type:     Object as PropType<MessagePlanning>,
    required: true,
  },
  agents: {
    type:     Array as PropType<Agent[]>,
    default:  () => [],
  },
  disabled: {
    type:     Boolean,
    default:  false,
  },
  // The agent takes anything sent during an OAuth2 request as its answer: the plan can't be confirmed or stopped
  pendingAuthentication: {
    type:     Boolean,
    default:  false,
  },
});

const emit = defineEmits(['confirm', 'stop', 'collapse']);

const isPlanCollapsed = ref<boolean>(props.value.isCollapsed || false);
const isTaskExpanded = ref<Record<number, boolean>>({});

const stickyWithDelay = ref(false);
let timeout: NodeJS.Timeout | null = null; // eslint-disable-line no-undef

const items = computed(() => (props.value.tasks || []).map(({
  summary, additionalInfo, agent: agentName, status
}) => {
  const agent = props.agents.find((a) => a.name === agentName);

  return {
    summary,
    additionalInfo,
    agent:  agent?.displayName || agent?.name || agentName,
    status: status || MessagePlanningStatus.Pending,
  };
}));

const spinningStatus = computed(() => props.value.status === MessagePlanningStatus.Pending ||
  props.value.status === MessagePlanningStatus.InProgress ||
  props.value.status === MessagePlanningStatus.Canceling);
const inactiveStatus = computed(() => props.value.status === MessagePlanningStatus.Canceling || props.value.status === MessagePlanningStatus.Canceled);

const totalTasks = computed(() => props.value.tasks?.length || 0);
const completedTasks = computed(() => props.value.tasks?.filter((task) => task.status === MessagePlanningStatus.Completed).length || 0);

const segments = computed<Array<{ color: StateColor; percent: number }>>(() => {
  const remainingTasks = totalTasks.value - completedTasks.value;

  // Determine the colors for the active and empty segments based on the inactive status
  const fillColor = inactiveStatus.value ? 'disabled' : 'info';
  const emptyColor = inactiveStatus.value ? 'rc-disabled-background' : 'disabled';

  // Initial progress bar segments, start with a minimal filled portion to indicate liveness
  // Otherwise, calculate the actual percentages based on completed and remaining tasks
  const fillPercent = completedTasks.value > 0 ? completedTasks.value / totalTasks.value * 100 : 1;
  const emptyPercent = completedTasks.value > 0 ? remainingTasks / totalTasks.value * 100 : 99;

  return [{
    color:   fillColor,
    percent: fillPercent,
  }, {
    color:   emptyColor,
    percent: emptyPercent,
  }] as Array<{ color: StateColor; percent: number }>;
});

const currentRunningTask = computed(() => {
  if (props.value.status === MessagePlanningStatus.InProgress) {
    return items.value.find((item) => item.status === MessagePlanningStatus.InProgress)?.summary;
  }

  return null;
});

const planningHeader = computed(() => {
  const distinctAgents = Array.from(new Set((props.value.tasks || []).map(({ agent }) => agent)));

  const approvalKey = props.value.approval ? 'withApproval' : 'withoutApproval';
  const collapseKey = isPlanCollapsed.value ? 'collapsed' : 'expanded';

  const completion = isPlanCollapsed.value && currentRunningTask.value ? `(${ completedTasks.value + 1 }/${ totalTasks.value })` : undefined;

  return t(`ai.planning.header.label.${ approvalKey }.${ collapseKey }.${ props.value.status }`, {
    count: distinctAgents.length,
    completion
  });
});

function togglePlan(event: Event) {
  event.preventDefault();
  event.stopPropagation();

  isTaskExpanded.value = {};
  isPlanCollapsed.value = !isPlanCollapsed.value;
  emit('collapse', isPlanCollapsed.value);
}

function toggleTask(index: number) {
  isTaskExpanded.value[index] = !isTaskExpanded.value[index];
}

watch(() => props.value.status, (newStatus) => {
  clearStickyTimeout();

  const shouldStick =
    newStatus === MessagePlanningStatus.Pending ||
    newStatus === MessagePlanningStatus.InProgress ||
    newStatus === MessagePlanningStatus.Canceling;

  if (shouldStick) {
    // Apply sticky immediately
    stickyWithDelay.value = true;
  } else {
    // Remove sticky after a delay of 2 seconds
    timeout = setTimeout(() => {
      stickyWithDelay.value = false;
    }, 2000);
  }
}, { immediate: true });

function clearStickyTimeout() {
  if (timeout) {
    clearTimeout(timeout);
    timeout = null;
  }
}

onBeforeUnmount(() => {
  clearStickyTimeout();

  // Collapse the panel when closing the chat
  if (!props.value.isCollapsed) {
    emit('collapse', true);
  }
});
</script>

<template>
  <div
    v-if="items.length"
    class="planning-state-container"
    :class="{
      'disabled-panel': props.disabled,
      'sticky': !props.disabled && stickyWithDelay,
      'collapsed': isPlanCollapsed
    }"
    data-testid="rancher-ai-ui-planning-status-info-content"
  >
    <div
      class="planning-state-header"
      @click="togglePlan"
      @keydown.enter.space="togglePlan"
    >
      <span>
        {{ planningHeader }}
      </span>
      <RcButton
        size="small"
        variant="ghost"
        class="collapse-button"
        :aria-expanded="!isPlanCollapsed"
        @click="togglePlan"
        @keydown.enter.space="togglePlan"
      >
        <i
          :aria-label="t(`ai.planning.actions.${ isPlanCollapsed ? 'expand' : 'collapse' }`)"
          :data-testid="'rancher-ai-ui-planning-status-info-toggle-collapse-button'"
          :class="['icon', isPlanCollapsed ? 'icon-chevron-down' : 'icon-chevron-up']"
        />
      </RcButton>
    </div>

    <div class="planning-state-progress">
      <StatusBar
        :segments="segments"
        class="align-center"
        aria-hidden="true"
      />
    </div>

    <div
      v-if="!isPlanCollapsed"
      class="planning-state-content"
    >
      <div
        v-for="(item, index) in items"
        :key="index"
        :class="[
          'planning-state-item',
          `planning-state-status-${ props.value.status === MessagePlanningStatus.Canceling || props.value.status === MessagePlanningStatus.Canceled ? MessagePlanningStatus.Canceling : item.status }`
        ]"
        :data-testid="`rancher-ai-ui-planning-status-info-item-${index}`"
      >
        <i
          v-if="item.status"
          :class="{
            'icon': true,
            'icon-spin': item.status === MessagePlanningStatus.Pending && spinningStatus,
            [STATUS_ICON[item.status]]: true,
          }"
        />
        <div class="task-content">
          <div class="task-header">
            <span class="label">{{ item.summary }}</span>
            <span
              v-if="isTaskExpanded[index] && item.additionalInfo"
              class="additional-info"
            >{{ item.additionalInfo }}</span>
            <RcButton
              v-if="item.additionalInfo"
              class="inline-button"
              small
              variant="ghost"
              :aria-label="isTaskExpanded[index] ? t('ai.planning.task.showLess') : t('ai.planning.task.showMore')"
              :aria-expanded="isTaskExpanded[index]"
              @click="toggleTask(index)"
            >
              <a>{{ isTaskExpanded[index] ? t('ai.planning.task.showLess') : t('ai.planning.task.showMore') }}</a>
            </RcButton>
          </div>
        </div>
        <ContextTag
          v-if="item.agent"
          :item="{
            valueLabel: item.agent
          }"
          :remove-enabled="false"
          type="user"
          class="agent"
        />
      </div>
    </div>

    <template v-if="props.value.approval">
      <div
        v-if="!props.value.status || props.value.status === MessagePlanningStatus.Pending"
        class="planning-state-actions"
      >
        <RcButton
          small
          variant="link"
          :aria-label="t('ai.planning.actions.cancel')"
          class="cancel-button"
          :disabled="props.pendingAuthentication"
          @click="emit('confirm', false)"
        >
          <span class="rc-button-label">
            {{ t('ai.planning.actions.cancel') }}
          </span>
        </RcButton>
        <RcButton
          small
          variant="tertiary"
          class="confirm-button"
          :disabled="props.pendingAuthentication"
          :aria-label="t('ai.planning.actions.confirm')"
          @click="emit('confirm', true)"
        >
          <i class="icon icon-play" />
          <span class="rc-button-label">
            {{ t('ai.planning.actions.confirm') }}
          </span>
        </RcButton>
      </div>
      <div
        v-else-if="props.value.status === MessagePlanningStatus.InProgress"
        class="planning-state-actions"
      >
        <RcButton
          small
          variant="link"
          :aria-label="t('ai.planning.actions.cancelRunning')"
          class="cancel-button"
          :disabled="props.pendingAuthentication"
          @click="emit('stop')"
        >
          <span class="rc-button-label">
            {{ t('ai.planning.actions.cancelRunning') }}
          </span>
        </RcButton>
      </div>
      <div
        v-else
        :class="[
          'planning-state-result',
          `planning-state-result-${ isPlanCollapsed ? 'collapsed' : 'expanded' }`,
          `planning-state-status-${ props.value.status }`
        ]"
      >
        <i :class="['icon', STATUS_ICON[props.value.status]]" />
        <span class="label">
          {{ t(`ai.planning.status.${ props.value.status }`) }}
        </span>
      </div>
    </template>
  </div>
</template>

<style scoped lang="scss">
.planning-state {
  &-progress {
    user-select: none;
  }

  &-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    min-width: 0;
    cursor: pointer;

    span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
      min-width: 0;
    }
  }

  &-container {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    margin-bottom: 16px;
    background: var(--body-bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    position: relative;
    transition: all 0.3s ease;

    &.sticky {
      position: sticky;
      top: 0;
      z-index: 10;
    }

    &::before {
      content: '';
      position: absolute;
      top: -26px; // +1 pixel is for the border offset
      left: -1px;
      right: -1px;
      height: 25px;
      background: var(--box-bg);
    }

    &::after {
      content: '';
      position: absolute;
      bottom: -21px; // +1 pixel is for the border offset
      left: -1px;
      right: -1px;
      height: 20px;
      background: linear-gradient(180deg, var(--box-bg) 25%, transparent 100%);
    }
  }

  &-content {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: 40vh;
    overflow-y: auto;
    animation: slideDown 0.3s ease-out;

    @keyframes slideDown {
      from {
        opacity: 0;
        max-height: 0;
      }
      to {
        opacity: 1;
        max-height: 1000px;
      }
    }
  }

  &-item, &-result {
    display: flex;
    align-items: center;
    line-height: 1.5;

    .label {
      word-break: break-word;
      white-space: pre-line;
      margin-right: auto;
    }

    .icon {
      line-height: 0.5;
      margin-right: 12px;
    }
  }

  &-item {
    align-items: baseline;

    .icon {
      align-self: flex-start;
      margin-top: 8px;
    }

    .agent {
      margin-left: 8px;
    }

    .task-content {
      flex: 1;
      min-width: 0;
      margin-right: auto;
    }

    .task-header {
      display: block;
      word-break: break-word;

      .label, .additional-info {
        margin-right: 4px;
      }
    }

    .inline-button {
      display: inline;
      height: auto;
      min-height: 0;
      padding: 0;
      border: none;
      line-height: inherit;
      font-size: inherit;
      color: inherit;
      background: transparent;
      vertical-align: baseline;

      a {
        color: inherit;
        text-decoration: underline;
      }

      &:hover, &:focus {
        color: inherit;
        background: transparent;
      }

      &:hover a {
        text-decoration: none;
      }
    }
  }

  &-actions, &-result {
    display: flex;
    justify-content: flex-end;
    margin-top: 16px;
  }

  &-result {
    margin-left: auto;

    &-collapsed {
      margin-top: 8px;
    }
  }

  &-actions {
    gap: 8px;

    .cancel-button, .confirm-button {
      white-space: unset;

      .icon {
        margin-right: 8px;
      }
    }

    .cancel-button:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  }

  &-status {
    &-in_progress, &-completed {
      .icon {
        color: var(--info);
      }
    }
    &-canceling {
      .icon, .label, .additional-info {
        opacity: 0.5;
      }
    }
    &-cancelled {
      .icon, .label {
        color: var(--error);
      }
    }
    &-failed {
      .icon, .label {
        color: var(--error);
      }
    }
  }
}

.collapse-button {
  max-height: 16px;
  color: var(--on-tertiary, var(--primary));
}

.rc-button-label {
  overflow-wrap: break-word;
  white-space: pre-line;
}

// -- TODO Start
// Remove when variant-link is properly styled in the future (same color as the theme)
.rc-button.variant-link, .rc-button.variant-link:hover {
  color: var(--on-tertiary, var(--primary));
}
.rc-button.variant-link:hover {
  background: var(--tertiary-hover, var(--accent-btn));
}
// -- TODO End
</style>
