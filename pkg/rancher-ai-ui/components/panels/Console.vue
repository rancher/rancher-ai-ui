<script lang="ts" setup>
import {
  ref, computed, nextTick,
  onMounted,
  watch
} from 'vue';
import type { PropType } from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import { isMac } from '@shell/utils/platform';
import RcButton from '@components/RcButton/RcButton.vue';
import Banner from '@components/Banner/Banner.vue';
import {
  AddContextOption, Agent, ChatUsage, FormattedMessage, LLMConfig, Message, Role
} from '../../types';
import SelectAgent from '../agent/SelectAgent.vue';
import AddContext from '../console/AddContext.vue';
import LlmModelLabel from '../console/LlmModelLabel.vue';
import TokenUsage from '../console/TokenUsage.vue';
import VerifyResultsDisclaimer from '../console/VerifyResultsDisclaimer.vue';
import { useInputComposable } from '../../composables/useInputComposable';
import { useSnapshotComposable } from '../../composables/useSnapshotComposable';
import { useSpeechRecognitionComposable, toSpeechLanguage } from '../../composables/useSpeechRecognitionComposable';
import { useUploadContextComposable } from '../../composables/useUploadContextComposable';
import { extractMessageText } from '../../utils/label';
import { getIconWithFallback } from '../../utils/icon';
import Chat from '../../handlers/chat';
// @ts-expect-error FIXME: Cannot find module '../../assets/microphone-icon.svg'
import microphoneIcon from '../../assets/microphone-icon.svg';
// @ts-expect-error FIXME: Cannot find module '../../assets/microphone-filled-icon.svg'
import microphoneFilledIcon from '../../assets/microphone-filled-icon.svg';

/**
 * Console panel for AI chat messages input and AI service's configuration.
 */

const store = useStore();
const { t } = useI18n(store);

const props = defineProps({
  activeChatId: {
    type:    String,
    default: '',
  },
  llmConfig: {
    type:     Object as PropType<LLMConfig | null>,
    default:  null,
  },
  agents: {
    type:     Array as PropType<Agent[]>,
    default:  () => [],
  },
  agentName: {
    type:    String,
    default: '',
  },
  disabled: {
    type:    Boolean,
    default: false,
  },
  messages: {
    type:    Array as PropType<Message[]>,
    default: () => [],
  },
  pendingResponse: {
    type:    Object as PropType<Message | null>,
    default: null,
  },
  hasPermissions: {
    type:    Boolean,
    default: true,
  },
  chatUsage: {
    type:    Object as PropType<ChatUsage | null>,
    default: null,
  }
});

defineExpose({ focusInput });

const emit = defineEmits([
  'input:content',
  'stop:content',
  'select:agent',
  'fetch:usage'
]);

const {
  inputText, updateInput, cleanInput, cleanInputAndTags, setConsoleRef
} = useInputComposable();

const { isSelecting, startSelection, stopSelection } = useSnapshotComposable({ onSelect: () => focusInput() });

const {
  clipboardText,
  error: uploadError,
  clearError: clearUploadError,
  refreshClipboard,
  addFile,
  addClipboard,
} = useUploadContextComposable();

const ADD_CONTEXT_SNAPSHOT = 'snapshot';
const ADD_CONTEXT_FILE = 'file';
const ADD_CONTEXT_CLIPBOARD = 'clipboard';

const fileInput = ref<HTMLInputElement | null>(null);

const addContextOptions = computed<AddContextOption[]>(() => [
  {
    id:    ADD_CONTEXT_SNAPSHOT,
    label: t('ai.console.addContext.snapshot'),
    icon:  'icon-snapshot',
  },
  {
    id:    ADD_CONTEXT_FILE,
    label: t('ai.console.addContext.uploadFile'),
    icon:  'icon-upload',
  },
  // Shown only when there is something to paste
  ...(clipboardText.value ? [{
    id:    ADD_CONTEXT_CLIPBOARD,
    label: t('ai.console.addContext.clipboard'),
    icon:  'icon-copy',
  }] : []),
]);

function openFilePicker() {
  if (fileInput.value) {
    // Allows selecting the same file again
    fileInput.value.value = '';
    fileInput.value.click();
  }
}

async function onFileSelected(event: Event) {
  const input = event.target as HTMLInputElement;

  await addFile(input?.files?.[0]);

  if (!uploadError.value) {
    focusInput();
  }
}

async function pasteClipboard() {
  await addClipboard();

  if (!uploadError.value) {
    focusInput();
  }
}

function selectAddContextOption(id: string) {
  clearUploadError();

  switch (id) {
  case ADD_CONTEXT_SNAPSHOT:
    // Let the dropdown close and release focus before the picker starts listening
    nextTick(() => startSelection());
    break;
  case ADD_CONTEXT_FILE:
    // The click must stay within the user gesture for the browser to open the file picker
    openFilePicker();
    break;
  case ADD_CONTEXT_CLIPBOARD:
    pasteClipboard();
    break;
  }
}

const {
  isSupported: isSpeechSupported,
  isListening,
  error: speechError,
  toggle: toggleSpeechRecognition,
  stop: stopSpeechRecognition,
  clearError: clearSpeechError,
} = useSpeechRecognitionComposable({
  onTranscript: showTranscript,
  getLanguage:  () => toSpeechLanguage(store.getters?.['i18n/current']?.()),
});

const promptTextarea = ref<HTMLTextAreaElement | null>(null);
const isFocused = ref(false);
const completeText = ref('');
const stopIconClass = ref('icon-stop');
const MAX_HEIGHT = 200;
const historyIndex = ref(-1);

const text = computed(() => {
  if (props.disabled) {
    return '';
  }

  return inputText.value;
});

function onInputMessage(event: Event) {
  clearWarnings();
  clearCompleteTextHistory();
  updateInput((event?.target as HTMLTextAreaElement)?.value);
  nextTick(autoResizePrompt);
}

function handleTextareaKeydown(event: KeyboardEvent) {
  if (event.key === 'Tab' && completeText.value) {
    event.preventDefault();
    updateInput(completeText.value);
    clearCompleteTextHistory();
    nextTick(autoResizePrompt);
  }

  // Skip Enter if response is pending
  if (event.key === 'Enter' && !event.shiftKey && !!props.pendingResponse) {
    event.preventDefault();
    event.stopPropagation();

    return;
  }

  // When there is completeText it will stop and not send Content
  if (event.key === 'Enter' && !event.shiftKey && completeText.value) {
    event.preventDefault();
    event.stopPropagation();

    return;
  }

  if (event.key === 'Enter' && !event.shiftKey) {
    sendContent(event);

    return;
  }

  // Fix a bug that makes the close chat not work on inputs
  // Same as the one done with IExtension
  if ((event.key?.toLowerCase() === 'k' && event.metaKey && event.shiftKey && isMac) || (event.key.toLowerCase() === 'k' && event.altKey && !isMac)) {
    event.preventDefault();
    event.stopPropagation();
    Chat.close(store);

    return;
  }

  // ArrowUp and Down will copy the previous/next user message
  if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && inputText.value === '') {
    event.preventDefault();
    copyUserPreviousMessage(event.key === 'ArrowUp' ? 'prev' : 'next');

    return;
  }
}

function copyUserPreviousMessage(direction: 'prev' | 'next') {
  const userMessages = ([...props.messages] as FormattedMessage[])
    .filter((m: FormattedMessage) => m.role === Role.User);

  if (!userMessages.length) {
    return;
  }

  // History Index is updated to keep the position of the shown message
  if (direction === 'prev') {
    historyIndex.value = historyIndex.value < userMessages.length - 1 ? historyIndex.value + 1 : historyIndex.value;
  } else {
    historyIndex.value = historyIndex.value > 0 ? historyIndex.value - 1 : -1;
  }

  // After reset it turn to be empty
  if (historyIndex.value === -1) {
    completeText.value = '';

    return;
  }

  const message = userMessages[userMessages.length - 1 - historyIndex.value];
  let text = extractMessageText(message);

  if (text) {
    text = cleanInputAndTags(text);

    completeText.value = text;
  }
}

/**
 * Helper to Clear the CompleteText and reset the HistoryIndex, used when sending a message or changing the chat to avoid showing wrong completeText
 *
 * It clears the input and handles the textarea resize before emitting the content
 * to avoid potential flickering in messages view autoscroll
 */
function clearCompleteTextHistory() {
  completeText.value = '';
  historyIndex.value = -1;
}

function sendContent(event: Event) {
  event.preventDefault();
  event.stopPropagation();

  const content = cleanInput(text.value);

  clearWarnings();
  clearCompleteTextHistory();
  updateInput('');
  autoResizePrompt();

  if (content) {
    nextTick(() => emit('input:content', content));
  }
}

function stopContent(event: Event) {
  event.preventDefault();
  event.stopPropagation();

  emit('stop:content');
}

function selectAgent(agentName: string) {
  emit('select:agent', agentName);
  nextTick(() => focusInput());
}

// Input text present when the recognition started: the transcript is appended to it
let speechBaseText = '';

/**
 * Shows the words recognized so far after the existing input text, without sending it.
 */
function showTranscript(transcript: string, isFinal: boolean) {
  const separator = speechBaseText && !/\s$/.test(speechBaseText) ? ' ' : '';

  clearCompleteTextHistory();
  updateInput(`${ speechBaseText }${ separator }${ transcript }`);
  nextTick(() => {
    autoResizePrompt();

    if (isFinal) {
      focusInput();
    }
  });
}

const speechDisabled = computed(() => props.disabled || !!props.pendingResponse);

const speechLabel = computed(() => t(isListening.value ? 'ai.console.actions.speech.stop' : 'ai.console.actions.speech.start'));

function toggleSpeech(event: Event) {
  event.preventDefault();
  event.stopPropagation();

  // Holding Enter/Space must not toggle the recognition repeatedly
  if (speechDisabled.value || (event as KeyboardEvent).repeat) {
    return;
  }

  if (!isListening.value) {
    speechBaseText = inputText.value || '';
  }

  toggleSpeechRecognition();
}

function clearWarnings() {
  clearSpeechError();
  clearUploadError();
}

function focusInput() {
  promptTextarea.value?.focus();
}

function autoResizePrompt() {
  const textarea = promptTextarea.value;

  if (textarea) {
    textarea.style.height = '36px';

    const scrollHeight = textarea.scrollHeight;
    const newHeight = scrollHeight > MAX_HEIGHT ? MAX_HEIGHT : scrollHeight;

    textarea.style.height = `${ newHeight }px`;
    textarea.style.overflowY = scrollHeight > MAX_HEIGHT ? 'auto' : 'hidden';
  }
}

watch(() => text.value, () => {
  nextTick(() => {
    autoResizePrompt();
  });
}, {});

watch(
  () => [props.disabled, props.activeChatId],
  ([newDisabled, newChatId], [oldDisabled, oldChatId]) => {
    // When changing chat, it needs to clear the completeText and reset the historyIndex to avoid showing wrong completeText
    if (oldChatId !== newChatId) {
      clearCompleteTextHistory();
    }

    if (newDisabled) {
      stopSelection();
    }

    if (!newDisabled && (oldDisabled || oldChatId !== newChatId)) {
      nextTick(() => {
        const active = document.activeElement;

        // Not taken from the chat menu, where the user can be when the chat is enabled
        if (!active?.closest?.('.chat-console-menu-container')) {
          focusInput();
        }
      });
    }
  }
);

watch(speechDisabled, (disabled) => {
  if (disabled) {
    stopSpeechRecognition();
  }
});

onMounted(() => {
  // TODO we can remove this when all supported versions have the 'icon-stop' icon available
  stopIconClass.value = getIconWithFallback('icon-stop', 'icon-close');

  setConsoleRef({
    focusInput,
    clearWarnings
  });

  nextTick(() => {
    autoResizePrompt();
  });
});
</script>

<template>
  <div
    class="chat-console"
    data-testid="rancher-ai-ui-chat-console"
  >
    <Banner
      v-if="uploadError"
      class="upload-error m-0"
      color="error"
      role="alert"
      closable
      :label="t(`ai.upload.errors.${ uploadError }`)"
      data-testid="rancher-ai-ui-chat-console-add-context-error"
      @close="clearUploadError"
    />
    <Banner
      v-if="isSelecting"
      class="snapshot-hint"
      color="info"
      role="status"
      data-testid="rancher-ai-ui-chat-console-snapshot-hint"
      :closable="true"
      :label="t('ai.snapshot.hint')"
      @close="stopSelection"
    />
    <Banner
      v-if="speechError"
      class="speech-error m-0"
      :color="speechError === 'noSpeech' ? 'warning' : 'error'"
      role="alert"
      closable
      :label="t(`ai.console.speech.errors.${ speechError }`)"
      data-testid="rancher-ai-ui-chat-console-speech-error"
      @close="clearSpeechError"
    />
    <div
      class="chat-input-body"
      :class="{
        focused: isFocused,
        'disabled-panel': props.disabled
      }"
    >
      <div
        v-if="completeText"
        class="chat-input-complete"
      >
        <div class="text">
          {{ completeText }}
        </div>
        <div class="tab-label-box">
          <span class="tab-label">Tab</span>
        </div>
      </div>
      <textarea
        ref="promptTextarea"
        class="chat-input"
        rows="1"
        :value="text"
        :placeholder="props.disabled || completeText ? '' : t('ai.console.prompt.placeholder')"
        :disabled="props.disabled"
        autocomplete="off"
        data-testid="rancher-ai-ui-chat-input-textarea"
        @input="onInputMessage"
        @keydown="handleTextareaKeydown"
        @focus="isFocused = true"
        @blur="isFocused = false"
      />
      <div class="chat-input-options">
        <div
          class="chat-input-manual-context-actions"
          data-testid="rancher-ai-ui-chat-console-manual-context-actions"
        >
          <AddContext
            :options="addContextOptions"
            :disabled="props.disabled"
            :active="isSelecting"
            @open="refreshClipboard"
            @select="selectAddContextOption"
          />
          <input
            ref="fileInput"
            type="file"
            class="hide"
            :disabled="props.disabled"
            data-testid="rancher-ai-ui-chat-console-add-context-file-input"
            @change="onFileSelected"
          >
        </div>
        <SelectAgent
          v-if="props.agents.length > 1"
          :agents="props.agents"
          :agent-name="props.agentName"
          :disabled="props.disabled"
          @select="selectAgent"
        />
        <div
          class="chat-input-actions"
          :class="{ 'disabled-panel': props.disabled }"
        >
          <RcButton
            v-if="isSpeechSupported"
            v-clean-tooltip="speechLabel"
            class="speech-button"
            :class="{ listening: isListening }"
            data-testid="rancher-ai-ui-chat-console-speech-toggle"
            :aria-label="speechLabel"
            :aria-pressed="isListening ? 'true' : 'false'"
            :disabled="speechDisabled"
            @click="toggleSpeech"
            @keydown.enter="toggleSpeech"
            @keydown.space="toggleSpeech"
          >
            <span
              class="speech-icon"
              :style="{ '--speech-icon': `url(${ isListening ? microphoneFilledIcon : microphoneIcon })` }"
              aria-hidden="true"
            />
          </RcButton>
          <RcButton
            v-if="!!props.pendingResponse"
            class="stop-button"
            data-testid="rancher-ai-ui-chat-console-stop-message"
            :aria-label="t('ai.console.actions.stop')"
            :disabled="props.disabled"
            @click="stopContent"
            @keydown.space="stopContent"
          >
            <i :class="['icon', stopIconClass]" />
          </RcButton>
          <RcButton
            v-else
            class="send-button"
            data-testid="rancher-ai-ui-chat-console-send-message"
            :aria-label="t('ai.console.actions.send')"
            :disabled="!cleanInput(text) || props.disabled"
            @click="sendContent"
            @keydown.enter="sendContent"
          >
            <i class="icon icon-lg icon-send" />
          </RcButton>
        </div>
      </div>
    </div>
    <div
      v-if="props.hasPermissions"
      class="chat-input-footer"
    >
      <div
        class="chat-console-row chat-console-chat-text-info"
        data-testid="rancher-ai-ui-chat-console-llm-info"
      >
        <LlmModelLabel
          :llm-config="props.llmConfig"
        />
        <VerifyResultsDisclaimer />
      </div>
      <div
        class="chat-console-row chat-console-chat-text-info"
        :class="{ 'token-usage-placeholder': !props.activeChatId }"
      >
        <TokenUsage
          :usage="props.chatUsage"
          :agents="props.agents"
        />
      </div>
    </div>
  </div>
</template>

<style lang='scss' scoped>
.chat-console {
  display: flex;
  flex-direction: column;
  padding: 0 16px 16px 16px;
  gap: 0.75rem;
  height: auto;
}

.chat-input-body {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--border);
  border-radius: 8px;
  background-color: var(--input-bg);
  transition: border-color 0.2s;
  /* The wrapper follows the height of its child */
  height: auto;
  min-height: min-content;
  position: relative;

  &.focused {
    border: solid 1px var(--active);
  }

  &.disabled {
    background-color: var(--disabled-bg);
  }
}

.chat-input-footer {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.chat-input-complete {
  padding: 12px 0px 0px 16px;
  position: absolute;
  right: 16px;
  left: 0;
  line-height: 1.4;
  // Harcoded colors used for both themes
  color: #94A3B8;
  display: flex;
  gap: 6px;
  .text {
    white-space: nowrap;
    overflow: hidden;
  }
  .tab-label-box {
    font-family: 'Lato';
    display: flex;
    padding: 3px 6px;
    align-items: center;
    border-radius: 4px;
    // Harcoded colors used for both themes
    border: 1px solid #BFC1D3;
    color: #BFC1D3;
    font-size: 10px;
    font-style: normal;
    font-weight: 400;
    line-height: normal;

    .tab-label {
      width: 16px;
    }
  }
}

.chat-input {
  display: block;
  border: none;
  background: transparent;
  padding: 12px 16px 0 16px;
  font-size: 1rem;
  outline: none;
  color: var(--input-text);
  width: 100%;
  resize: none;
  min-height: 36px;
  max-height: 200px;
  line-height: 1.4;
  box-sizing: border-box;
}

.chat-input-options {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 8px;
  padding: 8px;
  min-height: 36px;

  // Overrides the global and RcButton disabled background, including the child components buttons
  :deep(.btn:disabled) {
    &, &:hover, &:focus {
      background-color: transparent;
      border-color: transparent;
    }
  }
}

.chat-input-manual-context-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-right: auto;
}

.snapshot-hint {
  margin: 0;
}

.chat-input-actions {
  display: flex;
  align-items: center;
  gap: 8px;

  .rc-button {
    height: 32px;
    width: 32px;
    min-width: 32px;
    min-height: 32px;
  }

  .send-button {
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background-color: var(--accent-btn);
    color: var(--active);
    border-radius: 4px;
    border: none;

    &:disabled {
      color: var(--primary);
    }

    &:hover:not(:disabled) {
      background-color: #c6dcff;
      color: var(--primary);
    }
  }

  .rc-button.speech-button {
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--primary);
    background: transparent;
    border-radius: 4px;
    border: none;

    &:hover:not(:disabled) {
      background-color: var(--accent-btn);
    }

    &.listening {
      color: var(--error);
      background-color: var(--accent-btn);
      animation: speech-pulse 1.5s ease-in-out infinite;
    }

    // Masked so the icon inherits the button's text color
    .speech-icon {
      width: 18px;
      height: 18px;
      background-color: currentColor;
      mask: var(--speech-icon) center / contain no-repeat;
    }
  }

  .rc-button.stop-button {
    color: var(--primary);
    background: var(--tertiary, var(--accent-btn));
    padding: var(--rc-button-padding, 0 9px);

    &:disabled {
      color: var(--primary);
    }

    &:hover:not(:disabled) {
      background-color: #c6dcff;
    }
  }
}

@keyframes speech-pulse {
  0%, 100% {
    box-shadow: 0 0 0 0 transparent;
  }

  50% {
    box-shadow: 0 0 0 3px var(--error);
  }
}

@media (prefers-reduced-motion: reduce) {
  .chat-input-actions .rc-button.speech-button.listening {
    animation: none;
  }
}

.chat-console-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.chat-console-chat-text-info {
  font-family: Lato;
  font-size: 12px;
  font-style: normal;
  font-weight: 400;
  line-height: normal;
  justify-content: flex-start;
}

.token-usage-placeholder {
  visibility: hidden;
}
</style>