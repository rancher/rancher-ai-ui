import { PRODUCT_NAME } from '../product';
import { CoreStoreSpecifics, CoreStoreConfig } from '@shell/core/types';
import {
  ChatError,
  ChatMetadata,
  ConfirmationStatus, Message, MessageInternalSource, MessagePhase, MessageProcessingState, Role,
  MessagePlanning as MessagePlanningState,
  MessagePlanningStatus
} from '../types';
import { isPendingAuthenticationRequest } from '../utils/validator';

/**
 * Manages the state of chat conversations within the Rancher AI UI.
 *
 * At the moment, we only use a single chat, but this structure allows
 * for future expansion to multiple concurrent chats (chat history).
 */

interface Chat {
  id: string;
  msgIdCnt?: number;
  agentName?: string;
  messages: Record<string, Message>;
  processingState?: MessageProcessingState;
  planningState?: MessagePlanningState;
  error?: ChatError | null;
}

type MessageBox = Record<string, Message>;

interface State {
  session:  Record<string, any>;
  metadata: ChatMetadata | null;
  chats: Record<string, Chat>;
  messageBox: MessageBox
}

const getters = {
  session: (state: State) => {
    return state.session;
  },
  metadata: (state: State) => {
    return state.metadata;
  },
  agentName: (state: State) => (chatId: string) => {
    return state.chats[chatId]?.agentName;
  },
  messages: (state: State) => (chatId: string) => {
    return state.chats[chatId]?.messages || {};
  },
  message: (state: State) => ({ chatId, messageId }: { chatId: string; messageId: number | string }) => {
    return state.chats[chatId]?.messages[messageId] || null;
  },
  processingState: (state: State, _getters: any, _rootState: any, rootGetters: any) => (chatId: string) => {
    if (!state.metadata?.chatId) {
      return { phase: MessagePhase.Setup };
    }

    const messages = Object.values(state.chats[chatId]?.messages || {});

    // An OAuth2 request waits for the user until it is answered, even if its response is already completed
    if (messages.some(isPendingAuthenticationRequest)) {
      return {
        phase: MessagePhase.AwaitingConfirmation,
        label: rootGetters['i18n/t']('ai.processing.label.authenticationRequired')
      };
    }

    if (
      messages.length && messages[messages.length - 1]?.role === Role.Assistant &&
      messages[messages.length - 1]?.confirmation?.status === ConfirmationStatus.Confirmed
    ) {
      return { phase: MessagePhase.Confirming };
    }

    // If there is a message pending confirmation, enforce AwaitingConfirmation phase
    if (messages.find((msg) => msg.confirmation?.status === ConfirmationStatus.Pending)) {
      return { phase: MessagePhase.AwaitingConfirmation };
    }

    // If last message is from user, It mocks the MessagePhase.Processing phase in wsSend in advance
    if (messages.length && messages[messages.length - 1]?.role === Role.User) {
      return state.chats[chatId]?.processingState;
    }

    // Enforce current phase if there is a message being processed
    if (!!messages.find((msg) => msg.completed !== undefined && msg.completed === false)) {
      return state.chats[chatId]?.processingState;
    }

    // The user signed in, and the agent did not open the response with the answer yet
    if (state.chats[chatId]?.processingState?.phase === MessagePhase.ResumingAgent) {
      return state.chats[chatId].processingState;
    }

    return { phase: MessagePhase.Idle };
  },
  planningState: (state: State) => (chatId: string) => {
    return state.chats[chatId]?.planningState;
  },
  error: (state: State) => (chatId: string) => {
    return state.chats[chatId]?.error || null;
  },
  messageBox: (state: State) => (chatId: string) => {
    return state.messageBox[chatId];
  },
};

const mutations = {
  init(state: State, chatId: string) {
    if (!chatId || state.chats[chatId]) {
      return;
    }

    state.chats[chatId] = {
      id:       chatId,
      messages: {},
    };
  },

  setSession(state: State, sessionData: Record<string, any>) {
    state.session = {
      ...state.session,
      ...sessionData
    };
  },

  setMetadata(state: State, metadata: ChatMetadata) {
    if (state.metadata?.chatId && state.chats[state.metadata.chatId]) {
      state.chats[state.metadata.chatId].error = null;
    }

    state.metadata = {
      ...state.metadata,
      ...metadata
    };
  },

  setAgentName(state: State, args: { chatId: string; agentName: string }) {
    const { chatId, agentName } = args;

    if (!chatId || !state.chats[chatId]) {
      return;
    }

    state.chats[chatId].agentName = agentName;
  },

  addMessage(state: State, args: { chatId: string; message: Message }) {
    const { chatId, message } = args;

    if (!chatId || !state.chats[chatId]) {
      return;
    }

    if (state.chats[chatId].msgIdCnt === undefined) {
      state.chats[chatId].msgIdCnt = 0;
    }

    const msgId = ++state.chats[chatId].msgIdCnt;

    message.timestamp = message.timestamp || new Date();

    state.chats[chatId].messages[msgId] = {
      ...message,
      id: msgId
    };
  },

  updateMessage(state: State, args: { chatId: string; message: Partial<Message> }) {
    const { chatId, message } = args;

    if (!chatId || !state.chats[chatId] || !message.id || !state.chats[chatId].messages[message.id]) {
      return;
    }

    Object.assign(state.chats[chatId].messages[message.id], {
      ...state.chats[chatId].messages[message.id],
      ...message
    });
  },

  loadMessages(state: State, args: { chatId: string; messages: Message[] }) {
    const { chatId, messages } = args;

    if (!chatId || !state.chats[chatId]) {
      return;
    }

    state.chats[chatId].msgIdCnt = undefined;
    state.chats[chatId].messages = {};

    messages.forEach((message) => {
      if (state.chats[chatId].msgIdCnt === undefined) {
        state.chats[chatId].msgIdCnt = 0;
      }

      const msgId = ++state.chats[chatId].msgIdCnt;

      message.timestamp = message.timestamp || new Date();

      state.chats[chatId].messages[msgId] = {
        ...message,
        id: msgId
      };
    });
  },

  resetMessages(state: State, chatId: string) {
    if (!chatId || !state.chats[chatId]) {
      return;
    }

    state.chats[chatId].messages = {};
  },

  setProcessingState(state: State, args: { chatId: string; processingState: MessageProcessingState }) {
    const { chatId, processingState } = args;

    if (!chatId || !state.chats[chatId]) {
      return;
    }

    state.chats[chatId].processingState = processingState;
  },

  setPlanningState(state: State, args: { chatId: string; planningState: MessagePlanningState | null }) {
    const { chatId, planningState } = args;

    if (!chatId || !state.chats[chatId]) {
      return;
    }

    if (!planningState) {
      state.chats[chatId].planningState = undefined;

      return;
    }

    // Save the new planning state if none exists
    if (!state.chats[chatId].planningState?.messageId) {
      state.chats[chatId].planningState = planningState;

      return;
    }

    // Clear pending confirmations in the interval {planning message, the most recent message}
    if (planningState?.status === MessagePlanningStatus.Canceled || planningState?.status === MessagePlanningStatus.Failed || planningState?.status === MessagePlanningStatus.Completed) {
      const reverseMessageIds = Object.values(state.chats[chatId].messages)
        .filter((m) => m.role === Role.Assistant)
        .reverse()
        .map((m) => m.id as number);
      const planningMessageId = state.chats[chatId].planningState.messageId;

      for (const messageId of reverseMessageIds) {
        if (messageId === planningMessageId) {
          break;
        }

        const message = state.chats[chatId].messages[messageId];

        if (message?.confirmation?.status === ConfirmationStatus.Pending) {
          message.confirmation.status = ConfirmationStatus.Canceled;
        }
      }
    }

    // Replace the expired planning with the new one
    if (state.chats[chatId].planningState?.status === MessagePlanningStatus.Canceled || state.chats[chatId].planningState?.status === MessagePlanningStatus.Failed || state.chats[chatId].planningState?.status === MessagePlanningStatus.Completed) {
      state.chats[chatId].planningState = {
        ...planningState,
        messageId: planningState.messageId,
      };
    }

    // Update the items of the existing planning state, preserving the messageId
    state.chats[chatId].planningState.tasks = planningState?.tasks || [];
    state.chats[chatId].planningState.status = planningState?.status;
    state.chats[chatId].planningState.awaitingInput = planningState?.awaitingInput;
  },

  setError(state: State, args: { chatId: string; error: ChatError | null }) {
    const { chatId, error } = args;

    if (!chatId || !state.chats[chatId]) {
      return;
    }

    state.chats[chatId].error = error;
  },

  addToMessageBox(state: State, args: { chatId: string; message: Message }) {
    const { chatId, message } = args;

    if (!chatId) {
      return;
    }

    const lastMessage = state.chats[chatId]?.messages[state.chats[chatId].msgIdCnt || 0];

    // Confirmation in progress, skip
    if (lastMessage?.confirmation?.status === ConfirmationStatus.Pending) {
      return;
    }

    state.messageBox[chatId] = {
      ...message,
      source: MessageInternalSource.MessageBox
    };
  },

  clearMessageBox(state: State, chatId: string) {
    if (!chatId || !state.messageBox[chatId]) {
      return;
    }

    delete state.messageBox[chatId];
  },

  clearPendingConfirmations(state: State, chatId: string) {
    if (!chatId || !state.chats[chatId]) {
      return;
    }

    for (const message of Object.values(state.chats[chatId].messages)) {
      if (message.confirmation?.status === ConfirmationStatus.Pending) {
        message.confirmation.status = ConfirmationStatus.Canceled;
      }
      if (message.planningContent?.status === MessagePlanningStatus.Pending || message.planningContent?.status === MessagePlanningStatus.Canceling || message.planningContent?.status === MessagePlanningStatus.InProgress) {
        message.planningContent.status = MessagePlanningStatus.Canceled;
        state.chats[chatId].planningState = undefined;
      }
    }
  }
};

const actions = {
  init({ commit, state }: { commit: Function; state: State }, { chatId, messages }: { chatId: string; messages: Message[] }) {
    if (!!state.chats[chatId]) {
      return;
    }

    commit('init', chatId);

    if (messages && messages.length) {
      messages.forEach((message) => {
        commit('addMessage', {
          chatId,
          message
        });
      });
    }
  },

  async addMessage({ commit, state }: { commit: Function; state: State }, { chatId, message }: { chatId: string; message: Message }) {
    commit('addMessage', {
      chatId,
      message
    });

    return state.chats[chatId]?.msgIdCnt;
  },

  updateMessage({ commit }: { commit: Function; state: State }, { chatId, message }: { chatId: string; message: Message }) {
    commit('updateMessage', {
      chatId,
      message
    });
  }
};

const factory = (): CoreStoreSpecifics => {
  return {
    state: (): State => {
      return {
        session:    {},
        metadata:   null,
        chats:      {},
        messageBox: {},
      };
    },
    getters:   { ...getters },
    mutations: { ...mutations },
    actions:   { ...actions },
  };
};
const config: CoreStoreConfig = { namespace: `${ PRODUCT_NAME }/chat` };

export default {
  specifics: factory(),
  config
};