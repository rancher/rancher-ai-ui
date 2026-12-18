import chat from '../chat';
import { MessagePhase, Role } from '../../types';

const { getters } = chat.specifics as any;

const CHAT_ID = 'chat-1';

function buildState(processingState: any) {
  return {
    metadata: { chatId: CHAT_ID },
    chats:    {
      [CHAT_ID]: {
        id:       CHAT_ID,
        messages: {
          1: {
            id:        1,
            role:      Role.User,
            completed: true
          },
          2: {
            id:        2,
            role:      Role.Assistant,
            completed: true
          },
          3: {
            id:        3,
            role:      Role.System,
            completed: true
          },
        },
        processingState
      }
    },
    messageBox: {}
  };
}

describe('chat store', () => {
  describe('processingState', () => {
    it('should keep awaiting an authentication request when no message is in progress', () => {
      const processingState = {
        phase: MessagePhase.AwaitingConfirmation,
        label: 'Awaiting authentication'
      };

      expect(getters.processingState(buildState(processingState))(CHAT_ID)).toStrictEqual(processingState);
    });

    it('should be idle when no message is in progress', () => {
      expect(getters.processingState(buildState({ phase: MessagePhase.Finalizing }))(CHAT_ID)).toStrictEqual({ phase: MessagePhase.Idle });
    });
  });
});
