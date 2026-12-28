import chat from '../chat';
import {
  ConfirmationStatus, Message, MessageInternalSource, MessagePhase, MessageTemplateComponent, Role
} from '../../types';

const { getters, mutations, state: initialState } = chat.specifics as any;

const CHAT_ID = 'chat-1';

const user = {
  role:           Role.User,
  messageContent: 'Request'
} as Message;
const response = {
  role:           Role.Assistant,
  messageContent: 'Response',
  completed:      true
} as Message;
const errorMessage = {
  role:           Role.System,
  messageContent: 'Error',
  completed:      true,
  source:         MessageInternalSource.Error
} as Message;
// Stopped responses are loaded from the history as System messages without a template
const stoppedHistoryMessage = {
  role:           Role.System,
  messageContent: 'You stopped the previous response.',
  completed:      true
} as Message;
const notice = {
  role:            Role.System,
  completed:       true,
  templateContent: {
    component: MessageTemplateComponent.SystemMessage,
    content:   { message: 'The auto-scroll is now turned OFF' }
  }
} as Message;

const confirmation = (status: ConfirmationStatus) => ({
  ...response,
  confirmation: {
    actions: null,
    status
  }
}) as Message;

describe('chat store', () => {
  describe('processingState', () => {
    const phaseOf = (messages: Message[], storedPhase = MessagePhase.Idle) => {
      const state = initialState();

      mutations.init(state, CHAT_ID);
      mutations.setMetadata(state, { chatId: CHAT_ID });
      messages.forEach((message) => mutations.addMessage(state, {
        chatId:  CHAT_ID,
        message: { ...message }
      }));
      mutations.setProcessingState(state, {
        chatId:          CHAT_ID,
        processingState: { phase: storedPhase }
      });

      return getters.processingState(state)(CHAT_ID)?.phase;
    };

    it.each([
      ['no notice', []],
      ['a notice', [notice]],
      ['several notices', [notice, notice, notice]],
    ])('should be Confirming after a confirmed message followed by %s', (_, notices) => {
      expect(phaseOf([user, confirmation(ConfirmationStatus.Confirmed), ...notices])).toBe(MessagePhase.Confirming);
    });

    it.each([
      ['no notice', []],
      ['a notice', [notice]],
      ['several notices', [notice, notice, notice]],
    ])('should keep the phase of a request followed by %s', (_, notices) => {
      expect(phaseOf([user, ...notices], MessagePhase.Processing)).toBe(MessagePhase.Processing);
    });

    it.each([
      ['an error after a confirmed message', [confirmation(ConfirmationStatus.Confirmed), errorMessage]],
      ['an error and a notice after a confirmed message', [confirmation(ConfirmationStatus.Confirmed), errorMessage, notice]],
      ['an error after a request', [user, errorMessage]],
      ['an error and a notice after a request', [user, errorMessage, notice]],
      ['a stopped history message after a confirmed message', [confirmation(ConfirmationStatus.Confirmed), stoppedHistoryMessage]],
      ['a completed response after a confirmed message', [confirmation(ConfirmationStatus.Confirmed), response]],
      ['a canceled confirmation and a notice', [user, confirmation(ConfirmationStatus.Canceled), notice]],
    ])('should be Idle with %s', (_, messages) => {
      // A stored phase other than Idle proves that it is not used
      expect(phaseOf(messages, MessagePhase.Processing)).toBe(MessagePhase.Idle);
    });

    it('should leave Confirming when the next response starts', () => {
      const messages = [confirmation(ConfirmationStatus.Confirmed), notice, {
        ...response,
        completed: false
      }];

      expect(phaseOf(messages, MessagePhase.Working)).toBe(MessagePhase.Working);
    });
  });
});
