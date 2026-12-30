import {
  ref, computed, onMounted, ComputedRef, onBeforeUnmount
} from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import { NORMAN } from '@shell/config/types';
import { PRODUCT_NAME } from '../product';
import {
  ActionType,
  Agent,
  AgentSelectionMode,
  ChatError,
  ChatEvent,
  ChatEventType,
  ChatMetadata,
  ChatUsage,
  ConfirmationResponse,
  ConfirmationStatus,
  McpAuthenticationRequest,
  McpAuthenticationResponse,
  McpTokenRefreshResponse,
  Message,
  MessageAction,
  MessageInternalSource,
  MessageLabelKey,
  MessagePhase,
  MessagePlanning,
  MessagePlanningStatus,
  MessageProcessingState,
  MessageStopType,
  MessageTag,
  MessageTemplateComponent,
  MessageTimelineItemType,
  PlanningStopType,
  Role,
  SessionKey,
  Tag,
  ToolCall
} from '../types';
import { ToolName } from '../components/tools/types';
import { warn } from '../utils/log';
import {
  formatWSInputMessage, formatMessageRelatedResourcesActions, formatConfirmationActions, formatFileMessages,
  formatErrorMessage, formatSourceLinks,
  formatChatMetadata,
  formatChatErrorMessage,
  formatTools,
  formatSubAgentProcessingMetadata,
  formatAgentMetadata,
  formatMcpAuthenticationRequest,
  formatMcpRefreshTokenRequest,
  formatAuthenticationErrorMessage,
  formatStopMessage,
  formatPlanning
} from '../utils/format';
import { addTimelineItem } from '../utils/timeline';
import { validateUrl } from '../utils/url';
import { downloadFile } from '@shell/utils/download';
import { useContextComposable } from './useContextComposable';
import { useAIAgentApiComposable } from './useAIAgentApiComposable';
import { useToolsComposable } from './useToolsComposable';
import { useLocalStorageComposable } from './useLocalStorageComposable';
import AuthenticationHandler from '../handlers/authentication';
import Notifications from '../handlers/notification';

// The frames of the AI agent that are not text of the model. They are always whole and never have text of the model
const CONTROL_FRAMES: string[] = [Tag.MessageStart, Tag.MessageEnd, Tag.ProcessingTools];

const CONTROL_FRAME_TAGS: [Tag, Tag][] = [
  [Tag.ProcessingSubagentInitStart, Tag.ProcessingSubagentInitEnd],
  [Tag.ProcessingSubagentCompleteStart, Tag.ProcessingSubagentCompleteEnd],
  [Tag.McpResultStart, Tag.McpResultEnd],
  [Tag.ToolsStart, Tag.ToolsEnd],
  [Tag.PlanningStart, Tag.PlanningEnd],
  [Tag.ConfirmationStart, Tag.ConfirmationEnd],
  [Tag.AuthenticationRequestStart, Tag.AuthenticationRequestEnd],
  [Tag.TokenRefreshRequestStart, Tag.TokenRefreshRequestEnd],
  [Tag.AgentMetadataStart, Tag.AgentMetadataEnd],
  [Tag.StopStart, Tag.StopEnd],
  [Tag.ErrorStart, Tag.ErrorEnd],
  [Tag.AuthenticationErrorStart, Tag.AuthenticationErrorEnd],
  [Tag.ChatErrorStart, Tag.ChatErrorEnd],
];

const MAX_MESSAGES_BEFORE_RECOMMENDATION = 5;

// Shared across the chat panel mounts: the websocket outlives the panel and keeps calling the handlers of the instance that opened it
const chatUsage = ref<ChatUsage | null>(null);

/**
 * Composable for managing chat messages within the AI chat.
 *
 * It's designed to handle message sending, receiving, updating, and confirming,
 * as well as managing the chat phase and error states.
 *
 * It exposes methods to interact with WebSocket events and to manipulate chat messages.
 *
 * @returns Composable for managing chat messages within the AI chat.
 */
export function useChatMessageComposable(
  chatId: string,
  hasPermissions: ComputedRef<boolean>,
  agents: ComputedRef<Agent[]>,
  agentName: ComputedRef<string>,
  selectAgent: (name: string) => void // eslint-disable-line no-unused-vars
) {
  const store = useStore();
  const { t } = useI18n(store);

  const storage = useLocalStorageComposable();
  const { selectContext, selectedContext } = useContextComposable();
  const { toolsSelector } = useToolsComposable();
  const { refreshMcpAuthenticationToken, fetchUIToolsCalls, fetchChatUsage } = useAIAgentApiComposable();

  const principal = store.getters['rancher/byId'](NORMAN.PRINCIPAL, store.getters['auth/principalId']) || {};

  const currentMsg = ref<Message>({} as Message);

  // The current message ended a plan, which is notified with the planning message
  let planningEndNotified = false;

  // The thinking phase that is open. It gets an event with its first thought
  let thinking: { startedAt: Date; eventId?: string } | null = null;

  // The end of the text of the model when it can be the start of a think tag: the next frame decides
  let heldText = '';

  const chatMetadata = computed<ChatMetadata>(() => store.getters['rancher-ai-ui/chat/metadata'] || {});
  const isChatInitialized = computed(() => !!chatMetadata.value.chatId);

  const messageBox = computed(() => store.getters['rancher-ai-ui/chat/messageBox'](chatId));
  const messages = computed(() => Object.values(store.getters['rancher-ai-ui/chat/messages'](chatId)) as Message[]);
  const pendingResponse = computed(() => {
    // Find the last user message index, iterating from end
    let lastUserMessageIndex = -1;

    for (let i = messages.value.length - 1; i >= 0; i--) {
      if (messages.value[i].role === Role.User) {
        lastUserMessageIndex = i;
        break;
      }
    }

    // Find the last incomplete assistant message after the last user message
    let lastIncompleteAssistantMessageIndex = -1;

    if (lastUserMessageIndex !== -1) {
      for (let i = messages.value.length - 1; i > lastUserMessageIndex; i--) {
        if (messages.value[i].role === Role.Assistant && !messages.value[i].completed) {
          lastIncompleteAssistantMessageIndex = i;
          break;
        }
      }
    }

    if (lastIncompleteAssistantMessageIndex !== -1) {
      return messages.value[lastIncompleteAssistantMessageIndex];
    }

    return null;
  });

  const error = computed(() => store.getters['rancher-ai-ui/chat/error'](chatId));

  const processingState = computed(() => store.getters['rancher-ai-ui/chat/processingState'](chatId));
  const planningState = computed<MessagePlanning | null>(() => store.getters['rancher-ai-ui/chat/planningState'](chatId));

  const pendingPlanning = computed(() => {
    if (!planningState.value) {
      return false;
    }

    const isPlanningAwaitingApproval = planningState.value.status === MessagePlanningStatus.Pending;
    const isPlanningExecuting = planningState.value.status === MessagePlanningStatus.InProgress || planningState.value.status === MessagePlanningStatus.Canceling;

    return isPlanningAwaitingApproval || isPlanningExecuting;
  });

  const pendingPlanningTask = computed(() => {
    // No planning and no pending response related to a task in progress
    if (!pendingPlanning.value || !pendingResponse.value) {
      return false;
    }

    return planningState.value?.tasks.some((task) => task.status === MessagePlanningStatus.InProgress);
  });

  const setProcessingState = (processingState: MessageProcessingState) => {
    store.commit('rancher-ai-ui/chat/setProcessingState', {
      chatId,
      processingState
    });
  };

  const setPlanningState = (planningState: MessagePlanning | null) => {
    store.commit('rancher-ai-ui/chat/setPlanningState', {
      chatId,
      planningState
    });
  };

  function wsSend(ws: WebSocket, value: string) {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return;
    }

    ws.send(value);
  }

  function sendMessage(msg: string | Message, ws: WebSocket) {
    let role = Role.User;

    let summaryContent = '';
    let messageContent = msg as string;
    let contextContent = selectedContext.value;
    let labels = undefined;
    let source;

    // msg is type of Message
    if (msg && typeof msg === 'object' && msg.messageContent) {
      role = msg.role;

      summaryContent = msg.summaryContent || '';
      if (summaryContent) {
        labels = { [MessageLabelKey.Summary]: summaryContent };
      }

      messageContent = msg.messageContent || '';
      contextContent = msg.contextContent || [];
      source = msg.source;
    } else { /* msg is type of string */ }

    wsSend(ws, formatWSInputMessage({
      prompt:  messageContent,
      context: selectedContext.value,
      agent:   agentName.value,
      tools:   toolsSelector.value,
      labels
    }));

    const agentMetadata = { agent: agents.value.find((a) => a.name === agentName.value) || {} as Agent };

    addMessage({
      role,
      agentMetadata,
      summaryContent,
      messageContent,
      contextContent,
      source
    });

    if (source === MessageInternalSource.MessageBox) {
      clearMessageBox();
    }

    setProcessingState({ phase: MessagePhase.Processing });
  }

  async function addMessage(message: Message, parentId?: Message['id']) {
    return await store.dispatch('rancher-ai-ui/chat/addMessage', {
      chatId,
      message,
      ...(parentId ? { parentId } : {})
    });
  }

  function findChatEvent(id?: string) {
    return messages.value.flatMap((m) => m.timeline || []).find(({ event }) => event && event.id === id)?.event;
  }

  /**
   * Nothing runs in the AI agent anymore: the events that are still open get no end
   */
  function interruptChatEvents() {
    currentMsg.value.timeline?.forEach(({ event }) => {
      if (event && event.durationMs === undefined) {
        event.interrupted = true;
      }
    });
  }

  function updateMessage(message: Partial<Message>) {
    store.commit('rancher-ai-ui/chat/updateMessage', {
      chatId,
      message
    });
  }

  function confirmMessage({ message, result }: { message?: Message; result: boolean }, ws: WebSocket) {
    wsSend(ws, formatWSInputMessage({
      prompt: result ? ConfirmationResponse.Yes : ConfirmationResponse.No,
      agent:  message?.agentMetadata?.agent?.name || undefined, // This is required when Agent selection is manual
      tags:   [MessageTag.Confirmation]
    }));

    if (message) {
      updateMessage({
        id:           message.id,
        confirmation: {
          actions: message.confirmation?.actions || null,
          status:  result ? ConfirmationStatus.Confirmed : ConfirmationStatus.Canceled
        },
      });

      if (message.source === MessageInternalSource.MessageBox) {
        clearMessageBox();
      }
    }
  }

  function stopMessage(ws: WebSocket) {
    wsSend(ws, formatWSInputMessage({
      prompt: '',
      tags:   [MessageTag.Stop]
    }));
  }

  function getMessage(messageId: string) {
    return store.getters['rancher-ai-ui/chat/message']({
      chatId,
      messageId
    });
  }

  function buildMessage(agentName?: string): Message {
    const agent = agentName ? agents.value.find((a) => a.name === agentName) : null;

    return {
      role:           Role.Assistant,
      messageContent: '',
      agentMetadata:  {
        agent:         agent || null,
        selectionMode: agentName ? AgentSelectionMode.Manual : AgentSelectionMode.Auto,
      },
      completed: false
    };
  }

  function buildWelcomeMessage(): Message {
    return {
      role:            Role.System,
      templateContent: {
        component: MessageTemplateComponent.Welcome,
        content:   {
          principal,
          message: t('ai.message.system.welcome.info.message', {}, true),
        }
      },
      source:    MessageInternalSource.Welcome,
      completed: false,
    };
  }

  function buildNoPermissionMessage(): Message {
    return {
      role:            Role.System,
      templateContent: {
        component: MessageTemplateComponent.NoPermission,
        content:   {
          principal,
          message: 'empty',
        }
      },
      completed: false,
    };
  }

  function buildSystemMessage(args: { content: any; component?: MessageTemplateComponent; actions?: MessageAction[] }): Message {
    const {
      component = MessageTemplateComponent.SystemMessage,
      content,
      actions
    } = args;

    return {
      role:            Role.System,
      completed:       true,
      templateContent: {
        component,
        content
      },
      actions
    };
  }

  async function ensureSwitchAgentSuggestion(agentName = '') {
    if (
      agentName &&
      !store.getters['rancher-ai-ui/chat/session']?.[SessionKey.DISMISSED_AGENT_RECOMMENDATION] &&
      currentMsg.value.agentMetadata?.selectionMode === AgentSelectionMode.Auto &&
      Number(currentMsg.value.id) >= MAX_MESSAGES_BEFORE_RECOMMENDATION
    ) {
      const agent = agents.value.find((a) => a.name === agentName);

      const content = { message: t('ai.message.system.switchAgent.info', { agent: agent?.displayName || agentName }, true) };
      const actions = [
        {
          label:  t('ai.message.system.switchAgent.actions.confirm'),
          type:   ActionType.Button,
          action: () => {
            selectAgent(agentName);

            return {
              label:  t('ai.message.system.switchAgent.results.confirm', { agent: agent?.displayName || agentName }, true),
              status: ConfirmationStatus.Confirmed,
              icon:   'icon-checkmark'
            };
          },
        },
        {
          label:  t('ai.message.system.switchAgent.actions.dismiss'),
          type:   ActionType.Button,
          action: () => {
            // Dismiss future recommendations for this session (for all chats)
            store.commit('rancher-ai-ui/chat/setSession', { [SessionKey.DISMISSED_AGENT_RECOMMENDATION]: true });

            return {
              label:   t('ai.message.system.switchAgent.results.dismiss', {}, true),
              status:  ConfirmationStatus.Canceled,
              icon:    'icon-close'
            };
          },
        }
      ];

      const message = buildSystemMessage({
        content,
        actions
      });

      await addMessage(message, currentMsg.value.id);
    }
  }

  async function ensureAgentMcpAuthenticationRequest(ws: WebSocket, agents: Agent[], metadata: McpAuthenticationRequest) {
    const agent = agents.find((a) => a.name === metadata?.agent);

    if (agent) {
      const content = {
        agent,
        message: t('ai.message.system.agentTokenRefresh.info', {}, true)
      };
      const actions = [
        {
          label:  t('ai.message.system.agentTokenRefresh.actions.confirm'),
          type:   ActionType.Button,
          action: () => {
            AuthenticationHandler.createOauth2AuthenticationRequest(
              metadata,
              () => resolveOauth2Authentication(ws, McpAuthenticationResponse.Continue, MessagePhase.ResumingAgent),
              () => resolveOauth2Authentication(ws, McpAuthenticationResponse.Cancel, MessagePhase.Idle)
            );

            return {
              label:  t('ai.message.system.agentTokenRefresh.results.confirm', {}, true),
              status: ConfirmationStatus.Confirmed,
              icon:   'icon-checkmark'
            };
          },
        },
        {
          label:  t('ai.message.system.agentTokenRefresh.actions.dismiss'),
          type:   ActionType.Button,
          action: () => {
            resolveOauth2Authentication(ws, McpAuthenticationResponse.Cancel, MessagePhase.Idle);

            return {
              label:   t('ai.message.system.agentTokenRefresh.results.dismiss', {}, true),
              status:  ConfirmationStatus.Canceled,
              icon:    'icon-close'
            };
          },
        }
      ];

      const message = buildSystemMessage({
        component: MessageTemplateComponent.McpAuthenticationRequest,
        content,
        actions
      });

      await addMessage(message, currentMsg.value.id);

      Notifications.message().send(store, storage, message);
    }
  }

  function resolveOauth2Authentication(ws: WebSocket, response: McpAuthenticationResponse, nextPhase: MessagePhase) {
    wsSend(ws, response);

    setProcessingState({ phase: nextPhase });
  }

  async function notifyPreferencesUpdate({ key, value }: { key: string, value: any }) {
    const content = { message: t(`ai.message.system.updatePreferences.info.${ key }.${ value }`, {}, true) };

    const message = buildSystemMessage({ content });

    // Not currentMsg: it is empty when the panel was opened again after the socket
    await addMessage(message, pendingResponse.value?.id);
  }

  async function notifyStopMessage(type: MessageStopType | PlanningStopType) {
    const content = { message: t(`ai.message.system.${ type }.info`, {}, true) };

    const message = buildSystemMessage({ content });

    await addMessage(message, currentMsg.value.id);
  }

  // TODO: Consider to receice single step notifications directly from the agent instead of aggregating them in the plan message
  // This would allow the UI to show notifications for individual steps as they happen, for instance when a step fails or requires user input.
  function shouldNotifyMessage() {
    // The error was already notified when it arrived
    if (messages.value[messages.value.length - 1]?.source === MessageInternalSource.Error) {
      return false;
    }

    // The plan end was already notified with the planning message
    if (planningEndNotified) {
      return false;
    }

    // During a plan, only its approval and the steps waiting for the user's input or confirmation are notified
    if (pendingPlanning.value) {
      return planningState.value?.status === MessagePlanningStatus.Pending ||
        !!planningState.value?.awaitingInput ||
        currentMsg.value.confirmation?.status === ConfirmationStatus.Pending;
    }

    return true;
  }

  function onopen(event: { target: WebSocket }) {
    const ws = event.target;

    if (!ws) {
      return;
    }

    // A message is in the message box, send it immediately when WS connection is established
    if (messageBox.value) {
      sendMessage(messageBox.value, ws);
    }
  }

  async function onmessage(event: MessageEvent) {
    const ws = event.target as WebSocket;
    const data = event.data;

    if (!isChatInitialized.value) {
      try {
        processChatErrors(data);
        processChatMetadata(data);

        await ensureWelcomeMessage();

        fetchUsage({ reset: true });
      } catch (err) {
        setErrors({
          message: (err as Error)?.message || t('ai.error.chat.generic'),
          action:  {
            label:    t('ai.settings.goToSettings'),
            type:     ActionType.Button,
            resource: {
              detailLocation: {
                name:    `c-cluster-settings-${ PRODUCT_NAME }`,
                params: { cluster: 'local' }
              }
            }
          },
        });
      }
    } else {
      try {
        await processMessageData(ws, data);
      } catch (err) {
        processMessageErrorData(err as ChatError);
      }
    }
  }

  function onclose() {
    interruptThinking();

    if (currentMsg.value) {
      currentMsg.value.completed = true;
    }

    AuthenticationHandler.abortPendingRequests();

    clearMessageBox();

    setProcessingState({ phase: MessagePhase.Idle });
  }

  function processChatErrors(data: string) {
    if (data.startsWith(Tag.ChatErrorStart) && data.endsWith(Tag.ChatErrorEnd)) {
      const errorMessage = formatChatErrorMessage(data);

      throw errorMessage;
    }
  }

  function processChatMetadata(data: string) {
    const metadata = formatChatMetadata(data);

    if (metadata) {
      store.commit('rancher-ai-ui/chat/setMetadata', metadata);
    }
  }

  async function ensureWelcomeMessage() {
    // Conversation already started, no need to add welcome message
    if (messages.value?.length > 0) {
      return;
    }

    // Add Welcome message first
    setProcessingState({ phase: MessagePhase.Initializing });

    const msgId = await addMessage(buildWelcomeMessage());

    const welcomeMessage = getMessage(msgId);

    // Complete the welcome message with suggestions from tools call
    if (!toolsSelector.value?.name) {
      welcomeMessage.completed = true;

      setProcessingState({ phase: MessagePhase.Idle });

      return;
    }

    let prompt = `Provides 3 generic suggestions.
      - The suggestions should be a 'discovery' action. It introduces a related but broader Rancher or Kubernetes topic, helping the user learn.
      Examples: 1: How do I scale a deployment? 2: Check the resource usage for the local cluster 3: Show me the logs for the failing pod`;

    if (selectedContext.value?.length) {
      prompt = `Provides suggestions based on the CONTEXT.
        - The first 2 suggestions must be directly relevant to the current CONTEXT.
        - The third suggestion should be a 'discovery' action. It introduces a related but broader Rancher or Kubernetes topic, helping the user learn.
        Examples: 1: How do I scale the deployment? 2: Check the resource usage for the cluster 3: Show me the logs for the failing pod`;
    }

    try {
      welcomeMessage.tools = await fetchUIToolsCalls({
        chatId:  chatMetadata.value.chatId,
        prompt,
        context: selectedContext.value,
        tools:   {
          name:  toolsSelector.value.name,
          tools: [ToolName.Suggestions]
        }
      });
    } catch (err) {
      warn('Failed to fetch UI tools calls for the Welcome message:', err);
    } finally {
      welcomeMessage.completed = true;

      setProcessingState({ phase: MessagePhase.Idle });
    }
  }

  function isControlFrame(data: string) {
    return CONTROL_FRAMES.includes(data) ||
      CONTROL_FRAME_TAGS.some(([start, end]) => data.startsWith(start) && data.endsWith(end));
  }

  /**
   * Divides the text of the model at the think tags, which can arrive in any part of a frame, also split over frames
   */
  function processText(data: string) {
    const parts = (heldText + data).split(/(<\/?think>)/);
    const last = parts.pop() || '';
    const possibleTag = last.includes('<') ? last.slice(last.lastIndexOf('<')) : '';

    heldText = [Tag.ThinkingStart, Tag.ThinkingEnd].some((tag) => tag.startsWith(possibleTag)) ? possibleTag : '';

    [...parts, last.slice(0, last.length - heldText.length)].forEach((part) => {
      if (part === Tag.ThinkingStart) {
        thinking = thinking || { startedAt: new Date() };
      } else if (part === Tag.ThinkingEnd) {
        completeThinking();
      } else {
        addText(part);
      }
    });

    setProcessingState({ phase: thinking ? MessagePhase.Thinking : MessagePhase.GeneratingResponse });
  }

  function addText(text: string) {
    if (thinking) {
      addThoughts(text);
    } else {
      addAnswer(text);
    }
  }

  function addThoughts(text: string) {
    if (!thinking || currentMsg.value.completed !== false) {
      return;
    }

    const event = findChatEvent(thinking.eventId);

    if (event) {
      event.thoughts += text;
    } else if (text.trim()) {
      thinking.eventId = `thinking-${ currentMsg.value.id }-${ currentMsg.value.timeline?.length || 0 }`;

      addTimelineItem(currentMsg.value, {
        type:  MessageTimelineItemType.Event,
        event: {
          id:        thinking.eventId,
          type:      ChatEventType.Thinking,
          name:      '',
          thoughts:  text,
          startedAt: thinking.startedAt.toISOString()
        }
      });
    }
  }

  function completeThinking() {
    const event = thinking && findChatEvent(thinking.eventId);

    if (thinking && event) {
      event.durationMs = Date.now() - thinking.startedAt.getTime();
    }

    thinking = null;
  }

  /**
   * No more text comes for the open phase, nor for the possible start of a tag
   */
  function interruptThinking() {
    addText(heldText);
    heldText = '';

    const event = thinking && findChatEvent(thinking.eventId);

    if (event) {
      event.interrupted = true;
    }

    thinking = null;
  }

  function addAnswer(text: string) {
    if (currentMsg.value.completed !== false || (!currentMsg.value.messageContent && !text.trim())) {
      return;
    }

    if (text.startsWith(Tag.DocLinkStart) && text.endsWith(Tag.DocLinkEnd)) {
      currentMsg.value.sourceLinks = formatSourceLinks(currentMsg.value.sourceLinks || [], text);

      return;
    }

    // Trimmed now, as trimming the start of the whole text later would shift the places in the timeline
    currentMsg.value.messageContent += currentMsg.value.messageContent ? text : text.trimStart();

    if (currentMsg.value.messageContent?.includes(Tag.ToolsStart) && currentMsg.value.messageContent?.includes(Tag.ToolsEnd)) {
      const { tools, remaining } = formatTools(currentMsg.value.tools || [], currentMsg.value.messageContent);

      currentMsg.value.tools = tools;
      currentMsg.value.messageContent = remaining;
      currentMsg.value.timeline?.forEach((item) => {
        item.textOffset = Math.min(item.textOffset, remaining.length);
      });
    }
  }

  async function processMessageData(ws: WebSocket, data: string) {
    if (!isControlFrame(data)) {
      processText(data);

      return;
    }

    interruptThinking();

    switch (data) {
    case Tag.MessageStart:
      setProcessingState({ phase: MessagePhase.Working });

      const msgId = await addMessage(buildMessage(agentName.value));

      currentMsg.value = getMessage(msgId);
      planningEndNotified = false;
      break;
    case Tag.ProcessingTools:
      setProcessingState({ phase: MessagePhase.ProcessingTools });

      break;
    case Tag.MessageEnd:
      setProcessingState({ phase: MessagePhase.Idle });

      currentMsg.value.messageContent = currentMsg.value.messageContent?.replace(/[\r\n]+$/, '');
      currentMsg.value.completed = true;

      if (currentMsg.value.stopType) {
        if (currentMsg.value.stopType === MessageStopType.Manual || currentMsg.value.stopType === PlanningStopType.Manual) {
          await notifyStopMessage(currentMsg.value.stopType);
        }
      } else {
        await ensureSwitchAgentSuggestion(currentMsg.value.agentMetadata?.recommended);
      }

      fetchUsage();

      if (shouldNotifyMessage()) {
        Notifications.message().send(store, storage, currentMsg.value, planningState.value);
      }

      break;
    default:
      // It can come late, e.g. while a sign-in is open, and must not change the phase
      if (data.startsWith(Tag.ProcessingSubagentCompleteStart) && data.endsWith(Tag.ProcessingSubagentCompleteEnd)) {
        const metadata = formatSubAgentProcessingMetadata(data);
        const chatEvent = findChatEvent(metadata?.id);

        if (chatEvent) {
          Object.assign(chatEvent, metadata);
        }
        break;
      }

      setProcessingState({ phase: MessagePhase.GeneratingResponse });

      if (data.startsWith(Tag.ProcessingSubagentInitStart) && data.endsWith(Tag.ProcessingSubagentInitEnd)) {
        const metadata = formatSubAgentProcessingMetadata(data);

        // Released AI agents send no id
        if (metadata?.id) {
          addTimelineItem(currentMsg.value, {
            type:  MessageTimelineItemType.Event,
            event: metadata as ChatEvent
          });
        }
        break;
      }

      if (data.startsWith(Tag.AgentMetadataStart) && data.endsWith(Tag.AgentMetadataEnd)) {
        const metadata = formatAgentMetadata(data);

        if (metadata && currentMsg.value.agentMetadata) {
          currentMsg.value.agentMetadata.recommended = metadata.recommended;
        }
        break;
      }

      if (data.startsWith(Tag.AuthenticationRequestStart) && data.endsWith(Tag.AuthenticationRequestEnd)) {
        interruptChatEvents();

        const metadata = formatMcpAuthenticationRequest(data);

        if (!metadata || !validateUrl(metadata.url)) {
          throw {
            message: t('ai.error.oauth2.invalidMetadata'),
            key:     'message'
          };
        }

        await ensureAgentMcpAuthenticationRequest(ws, agents.value, metadata);

        setProcessingState({ phase: MessagePhase.AwaitingConfirmation });

        break;
      }

      if (data.startsWith(Tag.TokenRefreshRequestStart) && data.endsWith(Tag.TokenRefreshRequestEnd)) {
        const agentName = formatMcpRefreshTokenRequest(data);

        if (agentName) {
          await refreshMcpAuthenticationToken(agentName);

          wsSend(ws, McpTokenRefreshResponse.Confirm);

          setProcessingState({ phase: MessagePhase.RefreshingMcpToken });
        }

        break;
      }

      if (currentMsg.value.completed === false) {
        if (data.startsWith(Tag.ErrorStart) && data.endsWith(Tag.ErrorEnd)) {
          const err = formatErrorMessage(data);

          throw {
            message: err.message,
            key:     'message'
          };
        }

        if (data.startsWith(Tag.StopStart) && data.endsWith(Tag.StopEnd)) {
          const stop = formatStopMessage(data);

          currentMsg.value.stopType = stop?.type || null;

          break;
        }

        if (data.startsWith(Tag.McpResultStart) && data.endsWith(Tag.McpResultEnd)) {
          setProcessingState({ phase: MessagePhase.Finalizing });

          const relatedResourcesActions = formatMessageRelatedResourcesActions(data);

          if (!currentMsg.value.relatedResourcesActions) {
            currentMsg.value.relatedResourcesActions = [];
          }
          currentMsg.value.relatedResourcesActions.push(...relatedResourcesActions);
          break;
        }

        if (data.startsWith(Tag.ConfirmationStart) && data.endsWith(Tag.ConfirmationEnd)) {
          const confirmationActions = formatConfirmationActions(data);

          if (confirmationActions) {
            currentMsg.value.confirmation = {
              actions: confirmationActions,
              status:  ConfirmationStatus.Pending,
            };
            addTimelineItem(currentMsg.value, { type: MessageTimelineItemType.Confirmation });
            currentMsg.value.completed = true;

            break;
          }
        }

        if (data.startsWith(Tag.PlanningStart) && data.endsWith(Tag.PlanningEnd)) {
          const planning = formatPlanning(data);
          const messageId = currentMsg.value.id || '';

          if (planning) {
            setPlanningState({
              ...planning,
              messageId
            });

            // Pick the tools from the planning status and add them to the current message
            const hasTools = planning.tasks.some((task) => task.tools?.length);

            if (hasTools) {
              if (!currentMsg.value.tools) {
                currentMsg.value.tools = [];
              }

              currentMsg.value.tools = [
                ...currentMsg.value.tools,
                ...planning.tasks.reduce((acc, task) => {
                  if (task.tools?.length) {
                    acc.push(...task.tools);
                  }

                  return acc;
                }, [] as ToolCall[])
              ];
            }

            if (planningState.value?.messageId === messageId) {
              // New planning state - bound to the current message
              if (!currentMsg.value.timeline?.some(({ type }) => type === MessageTimelineItemType.Planning)) {
                addTimelineItem(currentMsg.value, { type: MessageTimelineItemType.Planning });
              }

              currentMsg.value.templateContent = {
                component: MessageTemplateComponent.Planning,
                content:   {
                  principal,
                  message: 'empty'
                }
              };
              currentMsg.value.planningContent = planning;
            } else {
              // Update the planning state - bound to a previous message
              updateMessage({
                id:              planningState.value?.messageId,
                planningContent: planningState.value as MessagePlanning,
              });
            }

            if ([
              MessagePlanningStatus.Completed,
              MessagePlanningStatus.Failed,
              MessagePlanningStatus.Canceled
            ].includes(planning.status as MessagePlanningStatus) && planningState.value?.messageId !== messageId) {
              // A plan ending in its own message is still incomplete here: it is notified at the message end
              Notifications.message().send(store, storage, getMessage(String(planningState.value?.messageId)));
              planningEndNotified = true;
            }
          }

          break;
        }

        if (data.startsWith(Tag.AuthenticationErrorStart) && data.endsWith(Tag.AuthenticationErrorEnd)) {
          const err = formatAuthenticationErrorMessage(data);

          throw {
            message: err.message,
            key:     'authentication'
          };
        }

        // The UI tools, and the frames that could not be read
        addAnswer(data);
      }

      break;
    }
  }

  function processMessageErrorData(error: ChatError) {
    setProcessingState({ phase: MessagePhase.Idle });

    const prefix = t(`ai.error.${ error.key || 'message' }`, {}, true);

    const errorMessage: Message = {
      role:           Role.System,
      messageContent: `${ prefix } ${ error.message || '' }`,
      timestamp:      new Date(),
      completed:      true,
      source:         MessageInternalSource.Error,
    };

    addMessage(errorMessage, currentMsg.value.completed === false ? currentMsg.value.id : undefined);

    Notifications.message().send(store, storage, errorMessage);
  }

  function downloadMessages() {
    downloadFile(
      `Rancher-liz-chat-${ chatId }_${ new Date().toISOString().slice(0, 10) }.txt`,
      formatFileMessages(principal, messages.value)
    );
  }

  function loadMessages(messages: Message[]) {
    store.commit('rancher-ai-ui/chat/loadMessages', {
      chatId,
      messages
    });
  }

  function resetMessages() {
    store.commit('rancher-ai-ui/chat/resetMessages', chatId);
  }

  function resetChatMetadata(args: { chatId: string | null } = { chatId: null }) {
    store.commit('rancher-ai-ui/chat/setMetadata', {
      chatId:      args.chatId,
      agents:      null,
      storageType: null
    });

    setPlanningState(null);

    fetchUsage({ reset: true });
  }

  function setErrors(error: ChatError | null = null) {
    store.commit('rancher-ai-ui/chat/setError', {
      chatId,
      error,
    });
  }

  function clearMessageBox() {
    store.commit('rancher-ai-ui/chat/clearMessageBox', chatId);
  }

  function clearPendingConfirmations() {
    store.commit('rancher-ai-ui/chat/clearPendingConfirmations', chatId);
  }

  async function fetchUsage({ reset }: { reset?: boolean } = {}) {
    if (reset) {
      chatUsage.value = null;
    }

    if (!chatMetadata.value.chatId) {
      return;
    }

    const activeChatId = chatMetadata.value.chatId;

    const usage = await fetchChatUsage(activeChatId);

    // Ignore the response if the user switched chat in the meantime
    if (activeChatId !== chatMetadata.value.chatId) {
      return;
    }

    if (usage) {
      chatUsage.value = usage;

      return;
    }

    // A failed refresh keeps the last known usage, a failed first load shows no usage instead of loading forever
    if (!chatUsage.value) {
      chatUsage.value = {} as ChatUsage;
    }
  }

  onMounted(() => {
    store.dispatch('rancher-ai-ui/chat/init', {
      chatId,
      messages: hasPermissions.value ? [] : [buildNoPermissionMessage()]
    });

    fetchUsage();
  });

  onBeforeUnmount(() => {
    AuthenticationHandler.abortPendingRequests();
  });

  return {
    onopen,
    onmessage,
    onclose,
    messages,
    messageBox,
    pendingResponse,
    pendingPlanning,
    pendingPlanningTask,
    sendMessage,
    addMessage,
    updateMessage,
    confirmMessage,
    stopMessage,
    selectContext,
    downloadMessages,
    loadMessages,
    resetMessages,
    clearMessageBox,
    clearPendingConfirmations,
    notifyPreferencesUpdate,
    chatMetadata,
    chatUsage,
    isChatInitialized,
    resetChatMetadata,
    processingState,
    error,
    resetErrors: () => setErrors(null),
  };
}