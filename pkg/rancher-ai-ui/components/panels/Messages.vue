<script lang="ts" setup>
import {
  ref, computed, watch, onBeforeUnmount, type PropType, type ComponentPublicInstance
} from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import {
  Message, FormattedMessage, Role, ChatError, MessageTemplateComponent, MessagePhase,
  MessageInternalSource,
  MessageProcessingState,
  MessageTimelineItem,
  MessageTimelineItemType,
  ChatEvent as ChatEventData,
  StorageKey,
  Agent
} from '../../types';
import { formatMessageContent } from '../../utils/format';
import MessageComponent from '../message/index.vue';
import ChatEvent from '../message/ChatEvent.vue';
import Welcome from '../message/template/Welcome.vue';
import NoPermission from '../message/template/NoPermissions.vue';
import SystemMessage from '../message/template/SystemMessage.vue';
import McpAuthenticationRequest from '../message/template/McpAuthenticationRequest.vue';
import Planning from '../message/template/Planning.vue';
import ScrollButton from '../ScrollButton.vue';
import { useScrollComposable } from '../../composables/useScrollComposable';
import { useLocalStorageComposable } from '../../composables/useLocalStorageComposable';

/**
 * Messages panel displaying the chat messages.
 *
 * Everything related to message rendering and auto-scrolling is handled here.
 */

/**
 * What is drawn on its own: an event, a text bubble or a template, in the order of arrival.
 */
interface MessageRow {
  key: string;
  message: FormattedMessage;
  event?: ChatEventData;
  isTemplate?: boolean;
  isEmbedded?: boolean; // another message, which arrived while this one was open
}

interface MessageGroup {
  message: Message;
  rows: MessageRow[];
}

const FALLBACK_VIEWPORT_HEIGHT = 600;
const RESPONSE_PEEK_HEIGHT = 100;

const store = useStore();
const { t } = useI18n(store);

const props = defineProps({
  activeChatId: {
    type:    String,
    default: '',
  },
  messages: {
    type:    Array as PropType<Message[]>,
    default: () => [],
  },
  pendingResponse: {
    type:    Object as PropType<Message | null>,
    default: null,
  },
  agents: {
    type:     Array as PropType<Agent[]>,
    default:  () => [],
  },
  systemErrors: {
    type:    Array as PropType<ChatError[]>,
    default: () => [],
  },
  processingState: {
    type:    Object as PropType<MessageProcessingState | null>,
    default: null,
  },
  layout: {
    type:    String,
    default: '',
  },
  disabled: {
    type:    Boolean,
    default: false,
  }
});

const emit = defineEmits([
  'update:message',
  'confirm:message',
  'send:message',
  'stop:message'
]);

const storage = useLocalStorageComposable();

const messagesView = ref<HTMLDivElement | null>(null);

const lastMessageContainer = ref<HTMLDivElement | null>(null);
const lastUserMessageContainer = ref<HTMLDivElement | null>(null);
const lastMessageObserver = ref<MutationObserver | null>(null);

// Ref callback to assign the last message container for auto-scrolling for each message/error list
const containerRef = (count: number, index: number) => {
  return (elem: Element | ComponentPublicInstance | null) => {
    // Assign the last message container for auto-scrolling
    if (index === count - 1) {
      lastMessageContainer.value = (elem as ComponentPublicInstance)?.$el || elem;
    }
    // Assign the second-to-last user message container for auto-scrolling
    // If this is a user message, the last one will be system or assistant message
    if (index === count - 2) {
      if (messageGroups.value[index]?.message.role === Role.User) {
        lastUserMessageContainer.value = (elem as ComponentPublicInstance)?.$el || elem;
      } else {
        lastUserMessageContainer.value = null;
      }
    }
  };
};

/**
 * Observes changes to the last message container to trigger auto-scrolling when content changes.
 * Skips scroll handling if observer is paused.
 */
function setupObserver(newContainer: HTMLDivElement | null) {
  // Clean up old observer
  if (lastMessageObserver.value) {
    lastMessageObserver.value.disconnect();
    lastMessageObserver.value = null;
  }

  // Setup new observer on the last message container
  if (newContainer) {
    lastMessageObserver.value = new MutationObserver((mutations) => {
      // Opening the details of an event, or its end, must not move the chat
      if (!mutations.every(({ target }) => isInsideEvent(target))) {
        handleMessageScroll();
      }
    });

    lastMessageObserver.value.observe(newContainer, {
      childList:     true,
      subtree:       true,
      characterData: true,
    });
  }
}

function isInsideEvent(node: Node) {
  return !!(node instanceof Element ? node : node.parentElement)?.closest('.chat-event');
}

/**
 * Continues scrolling to the bottom of the messages if the user has not touched the scroll manually.
 */
function keepScrollingToBottom() {
  requestAnimationFrame(() => scrollToBottom());
}

/**
 * Scrolls to the bottom of the messages based on auto-scroll settings and message type.
 */
function handleMessageScroll() {
  if (props.messages?.length <= 1) {
    return;
  }

  const lastRow = messageGroups.value[messageGroups.value.length - 1]?.rows.slice(-1)[0];

  const isAssistantMessage = lastRow?.message.role === Role.Assistant;
  const isErrorMessage = props.systemErrors?.length > 0;

  if (!isAssistantMessage || isErrorMessage) {
    requestAnimationFrame(() => {
      updateScrollState();

      scrollToBottom({ force: true });
    });

    return;
  }

  // The auto-scroll setting is enabled here.
  // Scroll to the bottom immediately.
  if (storage.get(StorageKey.ENABLE_AUTO_SCROLL)) {
    scrollToBottom();

    return;
  }

  const viewportHeight = messagesView.value?.clientHeight || FALLBACK_VIEWPORT_HEIGHT;
  // From the top of the last user request to the bottom of the response, including the events in between
  const lastContainer = lastMessageContainer.value;
  const firstContainer = lastUserMessageContainer.value || lastContainer;
  const lastRequestHeight = (lastContainer?.offsetTop || 0) + (lastContainer?.clientHeight || 0) - (firstContainer?.offsetTop || 0);

  // The auto-scroll setting is disabled here.
  // Scroll to the bottom until the (last user request + the first part of the assistant's response) is visible.
  if (lastRequestHeight + RESPONSE_PEEK_HEIGHT < viewportHeight) {
    scrollToBottom();
  // Stop scrolling automatically and update the scroll state to show the fast scroll button.
  } else {
    updateScrollState();
  }
}

const {
  fastScrollEnabled,
  updateScrollState,
  scrollToBottom
} = useScrollComposable(
  messagesView,
  () => props.layout
);

function formatMessage(m: Message): FormattedMessage {
  return {
    ...m,
    formattedMessageContent:  m.role === Role.Assistant || !!m.summaryContent ? formatMessageContent(m.messageContent || '') : m.messageContent,
    formattedThinkingContent: m.role === Role.Assistant ? formatMessageContent(m.thinkingContent || '') : '',
  };
}

/**
 * Divides a message at the items of its timeline.
 * Messages from the history have no timeline: the template comes first and all the text is one bubble.
 */
function getMessageRows(message: Message): MessageRow[] {
  const { messageContent = '', thinkingContent = '', timeline = [] } = message;
  const isPlanning = message.templateContent?.component === MessageTemplateComponent.Planning;

  const rows: MessageRow[] = [];
  const bubbles: FormattedMessage[] = [];

  let textStart = 0;
  let thinkingStart = 0;
  let bubbleKey = 'bubble';

  const addTemplate = () => rows.push({
    key:        'template',
    message:    formatMessage(message),
    isTemplate: true
  });

  const addBubble = ({ end, confirmation, force }: { end?: MessageTimelineItem; confirmation?: Message['confirmation']; force?: boolean }) => {
    // The plan card has the text of the approval
    if (isPlanning && message.planningContent?.approval) {
      return;
    }

    const text = messageContent.slice(textStart, end?.textOffset);
    const thinking = thinkingContent.slice(thinkingStart, end?.thinkingOffset);

    if (!force && !confirmation && !text.trim() && !thinking.trim()) {
      return;
    }

    const bubble = formatMessage({
      ...message,
      messageContent:  text,
      thinkingContent: thinking,
      confirmation,
      // Only the last text is still being written
      ...(end ? {
        thinking:  false,
        completed: true
      } : {})
    });

    bubbles.push(bubble);
    rows.push({
      key:     bubbleKey,
      message: bubble
    });
  };

  if (message.templateContent && !timeline.some(({ type }) => type === MessageTimelineItemType.Planning)) {
    addTemplate();

    if (!isPlanning) {
      return rows;
    }
  }

  timeline.forEach((item, index) => {
    addBubble({
      end:          item,
      confirmation: item.type === MessageTimelineItemType.Confirmation ? message.confirmation : undefined
    });

    textStart = item.textOffset;
    thinkingStart = item.thinkingOffset;
    bubbleKey = `bubble-${ index }`;

    if (item.event) {
      rows.push({
        key:   item.event.id,
        event: item.event,
        message
      });
    } else if (item.type === MessageTimelineItemType.Planning) {
      addTemplate();
    } else if (item.messageId) {
      const embedded = props.messages.find(({ id }) => id === item.messageId);

      if (embedded) {
        rows.push(...getMessageRows(embedded).map((row) => ({
          ...row,
          key:        `message-${ item.messageId }`,
          isEmbedded: true
        })));
      }
    }
  });

  const hasTimelineConfirmation = timeline.some(({ type }) => type === MessageTimelineItemType.Confirmation);

  addBubble({ confirmation: hasTimelineConfirmation ? undefined : message.confirmation });

  // The plan card alone: show that the answer is on its way, or what belongs to an answer without text
  if (isPlanning && !bubbles.length) {
    const isWaiting = !message.completed && !isAwaitingConfirmation.value;
    const hasExtras = message.tools?.length || message.relatedResourcesActions?.length || message.sourceLinks?.length;

    if (isWaiting || hasExtras) {
      addBubble({ force: true });
    }
  }

  // Shown once, with the last text of the answer
  const answer = [...bubbles].reverse().find((b) => b.messageContent?.trim() || b.confirmation) || bubbles[bubbles.length - 1];

  bubbles.filter((b) => b !== answer).forEach((b) => Object.assign(b, {
    tools:                   undefined,
    actions:                 undefined,
    relatedResourcesActions: undefined,
    sourceLinks:             undefined
  }));

  return rows;
}

const isAwaitingConfirmation = computed(() => props.processingState?.phase === MessagePhase.AwaitingConfirmation);

// The messages are in the order of their arrival
const messageGroups = computed<MessageGroup[]>(() => {
  const embeddedIds = new Set(props.messages.flatMap((m) => m.timeline || []).map(({ messageId }) => messageId).filter((id) => id));

  return props.messages
    .filter(({ id }) => !embeddedIds.has(id))
    .map((message) => ({
      message,
      rows: getMessageRows(message)
    }))
    .filter(({ rows }) => rows.length);
});

const systemErrorMessages = computed<FormattedMessage[]>(() => {
  return props.systemErrors.map((error) => ({
    role:                    Role.System,
    formattedMessageContent: error.message || t(error.key as string),
    timestamp:               new Date(),
    completed:               true,
    source:                  MessageInternalSource.Error,
    actions:                 error.action ? [error.action] : [],
    sourceLinks:             error.sourceLinks || []
  }));
});

function getMessageAttributes({ id, completed }: Message) {
  return {
    'data-testid':     `rancher-ai-ui-chat-message-box-${ id }`,
    'data-teststatus': `rancher-ai-ui-chat-message-status-${ id }-${ completed ? 'completed' : 'inprogress' }`,
  };
}

function getMessageTemplate(component?: MessageTemplateComponent) {
  switch (component) {
  case MessageTemplateComponent.Welcome:
    return Welcome;
  case MessageTemplateComponent.NoPermission:
    return NoPermission;
  case MessageTemplateComponent.SystemMessage:
    return SystemMessage;
  case MessageTemplateComponent.McpAuthenticationRequest:
    return McpAuthenticationRequest;
  case MessageTemplateComponent.Planning:
    return Planning;
  default:
    return null;
  }
}

function isSplash({ templateContent }: Message) {
  return templateContent?.component === MessageTemplateComponent.Welcome || templateContent?.component === MessageTemplateComponent.NoPermission;
}

// Scroll when the active chat changes
watch(
  () => props.activeChatId,
  (newVal, oldVal) => {
    if (newVal !== oldVal) {
      // Wait for the DOM to update with the new messages before scrolling
      requestAnimationFrame(() => {
        // Update scroll state to show/hide scroll button based on new content height
        updateScrollState();
        scrollToBottom({ force: true });
      });
    }
  },
  { immediate: true }
);

/**
 * Scroll when the last message/error changes (HTML content update)
 * It ensures the scroll mechanism works correctly for the last assistant message when its HTML content is updated.
 */
watch(
  lastMessageContainer,
  (container) => {
    setupObserver(container);

    if (container) {
      handleMessageScroll();
    }
  }
);

onBeforeUnmount(() => {
  // Cleanup observer
  if (lastMessageObserver.value) {
    lastMessageObserver.value.disconnect();
    lastMessageObserver.value = null;
  }
});
</script>

<template>
  <div
    ref="messagesView"
    class="chat-messages"
    data-testid="rancher-ai-ui-chat-messages"
  >
    <div
      v-for="({ message, rows }, i) in messageGroups"
      :key="message.id"
      :ref="containerRef(messageGroups.length, i)"
      class="chat-message-group"
      :class="{
        'has-planning': !!message.planningContent,
        'is-splash': isSplash(message),
      }"
      v-bind="getMessageAttributes(message)"
    >
      <template
        v-for="row in rows"
        :key="row.key"
      >
        <ChatEvent
          v-if="row.event"
          :class="{ 'disabled-panel': props.disabled }"
          :event="row.event"
          :agents="props.agents"
          :message-completed="row.message.completed"
        />
        <component
          :is="getMessageTemplate(row.message.templateContent?.component)"
          v-else-if="row.isTemplate"
          :class="{
            'chat-message-template': props.messages.length > 1,
          }"
          v-bind="row.isEmbedded ? getMessageAttributes(row.message) : {}"
          :agents="props.agents"
          :disabled="props.disabled"
          :pending-response="props.pendingResponse"
          :pending-confirmation="isAwaitingConfirmation"
          :message="row.message"
          @update:message="emit('update:message', $event)"
          @send:message="emit('send:message', $event)"
          @confirm:message="emit('confirm:message', $event)"
          @stop:message="emit('stop:message')"
          @collapse="keepScrollingToBottom"
        />
        <MessageComponent
          v-else
          v-bind="row.isEmbedded ? getMessageAttributes(row.message) : {}"
          :message="row.message"
          :disabled="props.disabled"
          :pending-response="props.pendingResponse"
          :pending-confirmation="isAwaitingConfirmation"
          @update:message="emit('update:message', $event)"
          @confirm:message="emit('confirm:message', $event)"
          @send:message="emit('send:message', $event)"
        />
      </template>
    </div>
    <MessageComponent
      v-for="(error, i) in systemErrorMessages"
      :key="i"
      :ref="containerRef(systemErrorMessages.length, i)"
      :data-testid="`rancher-ai-ui-chat-system-error-message-box-${ i + 1 }`"
      :message="error"
      :disabled="false"
    />
    <ScrollButton
      v-if="fastScrollEnabled && !props.disabled"
      class="chat-message-fast-scroll"
      @scroll="scrollToBottom({ force: true })"
    />
  </div>
</template>

<style lang='scss' scoped>
.chat-messages {
  flex: 1;
  overflow-y: auto;
  padding: 24px 12px 16px 12px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.chat-message-group {
  display: flex;
  flex-direction: column;
  gap: 16px;

  // The plan card sticks to the top of the panel, also when its message is scrolled out
  &.has-planning {
    display: contents;
  }

  &.is-splash {
    margin-top: auto;
  }
}

.chat-message-template {
  margin-bottom: 16px;
}

.chat-message-fast-scroll {
  position: sticky;
  bottom: 0px;
  margin-left: auto;
}
</style>
