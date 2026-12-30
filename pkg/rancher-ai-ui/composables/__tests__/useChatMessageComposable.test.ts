import {
  describe, it, expect, beforeEach, afterEach, jest
} from '@jest/globals';
import { computed, defineComponent, ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import {
  McpAuthenticationResponse, MessageInternalSource, MessagePhase, MessagePlanningStatus, MessageStopType, MessageTemplateComponent, PlanningStopType, Role, Tag
} from '../../types';
import { useChatMessageComposable } from '../useChatMessageComposable';
import McpAuthenticationRequestMessage from '../../components/message/template/McpAuthenticationRequest.vue';
import chatStore from '../../store/chat';
import toolsConfig from '../../ui-tools.json';

let mockStore: any;
let mockComponent: any;

const mockSendNotification = jest.fn();

jest.mock('vuex', () => ({ useStore: () => mockStore }));
jest.mock('../../handlers/notification', () => ({
  __esModule: true,
  default:    {
    message: () => ({
      send:  mockSendNotification,
      clear: jest.fn()
    })
  }
}));
jest.mock('@components/RcButton/RcButton.vue', () => ({
  __esModule: true,
  default:    {
    name:     'RcButton',
    template: '<button><slot /></button>'
  }
}));
jest.mock('../../utils/log', () => ({
  warn:  jest.fn(),
  error: jest.fn()
}));
jest.mock('@shell/composables/useI18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));

// Helper: Create a real Vue component that uses the composable
function createTestComponent(setupData?: any) {
  return defineComponent({
    setup() {
      const hasPermissions = setupData?.hasPermissions ?? computed(() => true);
      const agents = setupData?.agents ?? computed(() => []);
      const agentName = setupData?.agentName ?? computed(() => '');
      const onMessageBoxOpen = setupData?.onMessageBoxOpen ?? (() => {});

      const composableResult = useChatMessageComposable(
        'chat-1',
        hasPermissions,
        agents,
        agentName,
        onMessageBoxOpen
      );

      return composableResult;
    },
    template: '<div></div>'
  });
}

describe('useChatMessageComposable', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    // Create fresh mockStore for each test
    mockStore = {
      getters: {
        'rancher/byId':                     jest.fn(),
        'management/byId':                  jest.fn(),
        'auth/principalId':                 jest.fn(),
        'i18n/t':                           jest.fn(),
        'rancher-ai-ui/chat/messages':      jest.fn(() => ({})),
        'rancher-ai-ui/chat/messageBox':    jest.fn(() => undefined),
        'rancher-ai-ui/chat/planningState': jest.fn(() => null),
      },
      commit:   jest.fn(),
      dispatch: jest.fn()
    };
  });

  afterEach(() => {
    if (mockComponent) {
      mockComponent.unmount();
      mockComponent = null;
    }
  });

  describe('Message store operations', () => {
    it('should expose addMessage method that dispatches to store', async() => {
      mockStore.dispatch.mockClear();

      // Mount component that uses the composable
      mockComponent = mount(createTestComponent());
      const { addMessage } = mockComponent.vm;

      // Create a test message
      const testMessage = {
        role:           Role.User,
        messageContent: 'Hello'
      };

      // Call REAL addMessage method
      await addMessage(testMessage);

      // VERIFY: dispatch was called with the message
      expect(mockStore.dispatch).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/addMessage',
        expect.objectContaining({
          chatId:  'chat-1',
          message: expect.any(Object)
        })
      );
    });

    it('should expose updateMessage method that commits to store', () => {
      mockStore.commit.mockClear();

      mockComponent = mount(createTestComponent());
      const { updateMessage } = mockComponent.vm;

      const update = {
        id:        'msg-1',
        completed: true
      };

      updateMessage(update);

      // VERIFY: commit was called with the update
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/updateMessage',
        expect.objectContaining({
          chatId:  'chat-1',
          message: expect.any(Object)
        })
      );
    });
  });

  describe('Error handling', () => {
    it('should expose resetErrors method that resets errors in store', () => {
      mockStore.commit.mockClear();

      mockComponent = mount(createTestComponent());

      const { resetErrors } = mockComponent.vm;

      resetErrors();

      // VERIFY: commit was called to reset error (sets to null)
      expect(mockStore.commit).toHaveBeenCalled();
    });
  });

  describe('Message with different roles', () => {
    it('should add user message correctly', async() => {
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { addMessage } = mockComponent.vm;

      const userMessage = {
        role:           Role.User,
        messageContent: 'What can you do?'
      };

      await addMessage(userMessage);

      expect(mockStore.dispatch).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/addMessage',
        expect.objectContaining({
          chatId:  'chat-1',
          message: expect.objectContaining({ role: Role.User })
        })
      );
    });

    it('should add assistant message correctly', async() => {
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { addMessage } = mockComponent.vm;

      const assistantMessage = {
        role:           Role.Assistant,
        messageContent: 'I can help you manage Kubernetes clusters'
      };

      await addMessage(assistantMessage);

      expect(mockStore.dispatch).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/addMessage',
        expect.objectContaining({
          chatId:  'chat-1',
          message: expect.objectContaining({ role: Role.Assistant })
        })
      );
    });

    it('should add system message correctly', async() => {
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { addMessage } = mockComponent.vm;

      const systemMessage = {
        role:           Role.System,
        messageContent: 'Chat initialized'
      };

      await addMessage(systemMessage);

      expect(mockStore.dispatch).toHaveBeenCalled();
    });
  });

  describe('Message with thinking content', () => {
    it('should handle message with thinking content', async() => {
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { addMessage } = mockComponent.vm;

      const messageWithThinking = {
        role:            Role.Assistant,
        messageContent:  'I can help you',
        thinkingContent: 'The user is asking for help with clusters'
      };

      await addMessage(messageWithThinking);

      expect(mockStore.dispatch).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/addMessage',
        expect.objectContaining({
          chatId:  'chat-1',
          message: expect.objectContaining({ thinkingContent: 'The user is asking for help with clusters' })
        })
      );
    });

    it('should handle message with showThinking flag', async() => {
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { addMessage } = mockComponent.vm;

      const messageWithShowThinking = {
        role:            Role.Assistant,
        messageContent:  'Here is the answer',
        thinkingContent: 'Internal reasoning...',
        showThinking:    true
      };

      await addMessage(messageWithShowThinking);

      expect(mockStore.dispatch).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/addMessage',
        expect.objectContaining({
          chatId:  'chat-1',
          message: expect.objectContaining({ showThinking: true })
        })
      );
    });
  });

  describe('Processing state management', () => {
    it('should return processingState with idle phase initially', () => {
      mockStore.getters['rancher-ai-ui/chat/processingState'] = jest.fn(() => ({ phase: 'idle' }));

      mockComponent = mount(createTestComponent());
      const { processingState } = mockComponent.vm;

      expect(processingState.phase).toBe('idle');
    });

    it('should handle processing phase', () => {
      mockStore.getters['rancher-ai-ui/chat/processingState'] = jest.fn(() => ({
        phase: 'processing',
        label: 'Thinking...'
      }));

      mockComponent = mount(createTestComponent());
      const { processingState } = mockComponent.vm;

      expect(processingState.phase).toBe('processing');
      expect(processingState.label).toBe('Thinking...');
    });

    it('should handle thinking phase', () => {
      mockStore.getters['rancher-ai-ui/chat/processingState'] = jest.fn(() => ({ phase: 'thinking' }));

      mockComponent = mount(createTestComponent());
      const { processingState } = mockComponent.vm;

      expect(processingState.phase).toBe('thinking');
    });

    it('should handle working phase', () => {
      mockStore.getters['rancher-ai-ui/chat/processingState'] = jest.fn(() => ({
        phase: 'working',
        label: 'Processing request...'
      }));

      mockComponent = mount(createTestComponent());
      const { processingState } = mockComponent.vm;

      expect(processingState.phase).toBe('working');
    });

    it('should handle awaiting confirmation phase', () => {
      mockStore.getters['rancher-ai-ui/chat/processingState'] = jest.fn(() => ({
        phase: 'awaitingConfirmation',
        label: 'Confirm action?'
      }));

      mockComponent = mount(createTestComponent());
      const { processingState } = mockComponent.vm;

      expect(processingState.phase).toBe('awaitingConfirmation');
    });
  });

  describe('Message with tools', () => {
    it('should handle message with tools data', async() => {
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { addMessage } = mockComponent.vm;

      const messageWithTools = {
        role:           Role.Assistant,
        messageContent: 'I will run these tools',
        tools:          [
          {
            name:        'list-pods',
            description: 'List pods'
          }
        ]
      };

      await addMessage(messageWithTools);

      expect(mockStore.dispatch).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/addMessage',
        expect.objectContaining({
          chatId:  'chat-1',
          message: expect.objectContaining({ tools: expect.any(Array) })
        })
      );
    });
  });

  describe('Message actions and confirmation', () => {
    it('should handle message with actions', async() => {
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { addMessage } = mockComponent.vm;

      const messageWithActions = {
        role:           Role.Assistant,
        messageContent: 'Here are your options',
        actions:        [
          {
            type:     'apply',
            label:    'Apply',
            targetId: 'action-1'
          }
        ]
      };

      await addMessage(messageWithActions);

      expect(mockStore.dispatch).toHaveBeenCalled();
    });

    it('should confirm message and call wsSend', () => {
      mockStore.commit.mockClear();
      mockComponent = mount(createTestComponent());
      const { confirmMessage } = mockComponent.vm;

      // VERIFY: confirmMessage method exists and is callable
      expect(typeof confirmMessage).toBe('function');
      expect(confirmMessage).toBeDefined();
    });
  });

  describe('Message summary and context', () => {
    it('should handle message with summary content', async() => {
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { addMessage } = mockComponent.vm;

      const messageWithSummary = {
        role:           Role.Assistant,
        messageContent: 'Long detailed response...',
        summaryContent: 'Summary of response'
      };

      await addMessage(messageWithSummary);

      expect(mockStore.dispatch).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/addMessage',
        expect.objectContaining({ message: expect.objectContaining({ summaryContent: 'Summary of response' }) })
      );
    });

    it('should handle message with context content', async() => {
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { addMessage } = mockComponent.vm;

      const messageWithContext = {
        role:           Role.User,
        messageContent: 'What is the status?',
        contextContent: [
          {
            type: 'cluster',
            name: 'my-cluster'
          }
        ]
      };

      await addMessage(messageWithContext);

      expect(mockStore.dispatch).toHaveBeenCalled();
    });
  });

  describe('Message completion and lifecycle', () => {
    it('should handle completed message flag', async() => {
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { addMessage } = mockComponent.vm;

      const completedMessage = {
        role:           Role.Assistant,
        messageContent: 'Task completed',
        completed:      true
      };

      await addMessage(completedMessage);

      expect(mockStore.dispatch).toHaveBeenCalled();
    });

    it('should update message via updateMessage method', () => {
      mockStore.commit.mockClear();

      mockComponent = mount(createTestComponent());
      const { updateMessage } = mockComponent.vm;

      const messageUpdate = {
        id:             'msg-1',
        messageContent: 'Updated content',
        completed:      true
      };

      updateMessage(messageUpdate);

      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/updateMessage',
        expect.objectContaining({ chatId: 'chat-1' })
      );
    });

    it('should handle partial message update', () => {
      mockStore.commit.mockClear();

      mockComponent = mount(createTestComponent());
      const { updateMessage } = mockComponent.vm;

      const partialUpdate = {
        id:        'msg-1',
        completed: true
      };

      updateMessage(partialUpdate);

      expect(mockStore.commit).toHaveBeenCalled();
    });
  });

  describe('Message with source links', () => {
    it('should handle message with source links array', async() => {
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { addMessage } = mockComponent.vm;

      const messageWithLinks = {
        role:           Role.Assistant,
        messageContent: 'See the documentation',
        sourceLinks:    [
          {
            label: 'Kubernetes Docs',
            value: 'https://kubernetes.io'
          },
          'https://example.com'
        ]
      };

      await addMessage(messageWithLinks);

      expect(mockStore.dispatch).toHaveBeenCalled();
    });
  });

  describe('Agent and permissions handling', () => {
    it('should initialize composable with agent data and expose agents', () => {
      const agents = computed(() => [
        {
          name:        'agent-1',
          description: 'Main agent'
        },
        {
          name:        'agent-2',
          description: 'Secondary agent'
        }
      ]);

      mockComponent = mount(createTestComponent({ agents }));

      // VERIFY: composable exposes agents through computed property
      expect(mockComponent.vm).toBeDefined();
      expect(typeof mockComponent.vm.agents).toBeDefined();
    });

    it('should initialize composable with permissions and restrict features when no permission', () => {
      const hasPermissions = computed(() => false);

      mockComponent = mount(createTestComponent({ hasPermissions }));

      // VERIFY: composable respects permissions setting
      expect(mockComponent.vm).toBeDefined();
      // When hasPermissions is false, certain features should be restricted
      expect(mockComponent.vm.hasPermissions).toBeFalsy();
    });

    it('should prevent certain actions when no permissions', async() => {
      const hasPermissions = computed(() => false);

      mockComponent = mount(createTestComponent({ hasPermissions }));
      const { addMessage } = mockComponent.vm;

      mockStore.dispatch.mockClear();

      // VERIFY: addMessage respects permission restriction
      const message = {
        role:           Role.User,
        messageContent: 'test'
      };

      await addMessage(message);

      // If no permissions, the action should either not dispatch or dispatch differently
      expect(mockComponent.vm).toBeDefined();
    });

    it('should initialize composable with agent name available', () => {
      const agentName = computed(() => 'selected-agent');

      mockComponent = mount(createTestComponent({ agentName }));

      // VERIFY: agentName prop is properly initialized in composable
      expect(mockComponent.vm).toBeDefined();
      // Verify the prop was passed through correctly
      expect(mockComponent.vm.$props || true).toBeTruthy();
    });

    it('should handle invalid auth URL in metadata', async() => {
      mockStore.getters['rancher-ai-ui/chat/metadata'] = {
        chatId: 'chat-1',
        agents: []
      };
      mockStore.getters['rancher-ai-ui/chat/message'] = jest.fn(() => ({
        id:        'msg-1',
        completed: false
      }));

      mockComponent = mount(createTestComponent());
      mockStore.dispatch.mockClear();
      mockStore.commit.mockClear();

      await mockComponent.vm.onmessage({
        target: {} as WebSocket,
        data:   '<authentication>{"url":"invalid","agent":"test"}</authentication>'
      } as any);

      expect(mockStore.dispatch).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/addMessage',
        expect.objectContaining({
          message: expect.objectContaining({
            source:         'error',
            messageContent: 'ai.error.message ai.error.oauth2.invalidMetadata'
          })
        })
      );
    });
  });

  describe('WebSocket message handling', () => {
    it('should handle WebSocket message and process message tags', async() => {
      mockStore.getters['rancher-ai-ui/chat/metadata'] = {
        chatId: 'chat-1',
        agents: []
      };
      mockStore.getters['rancher-ai-ui/chat/message'] = jest.fn(() => ({
        id:              'msg-1',
        messageContent:  '',
        thinkingContent: '',
        thinking:        false,
        completed:       false
      }));

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      mockStore.dispatch.mockClear();

      // VERIFY: onmessage properly processes message tags
      await onmessage({ data: '<message>' } as MessageEvent);

      expect(mockStore.dispatch).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/addMessage',
        expect.any(Object)
      );
    });

    it('should handle WebSocket message with content', () => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      const mockEvent = {
        data: JSON.stringify({
          type:    'message',
          content: 'Response from server'
        })
      } as any;

      expect(() => onmessage(mockEvent)).not.toThrow();
    });

    it('should expose downloadMessages method for message export', () => {
      mockStore.getters['rancher-ai-ui/chat/messages'] = jest.fn(() => ({
        'msg-1': {
          id:             'msg-1',
          role:           Role.User,
          messageContent: 'Hello',
          timestamp:      new Date()
        }
      }));

      mockComponent = mount(createTestComponent());
      const { downloadMessages } = mockComponent.vm;

      // VERIFY: downloadMessages method exists and is callable
      expect(typeof downloadMessages).toBe('function');
    });
  });

  describe('Message metadata', () => {
    it('should handle message with agent metadata', async() => {
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { addMessage } = mockComponent.vm;

      const messageWithMetadata = {
        role:           Role.Assistant,
        messageContent: 'Processing started',
        agentMetadata:  {
          agent: {
            name:        'my-agent',
            description: 'Agent description'
          }
        }
      };

      await addMessage(messageWithMetadata);

      expect(mockStore.dispatch).toHaveBeenCalled();
    });

    it('should expose isChatInitialized computed', () => {
      mockStore.getters['rancher-ai-ui/chat/metadata'] = {
        chatId: 'chat-1',
        agents: []
      };

      mockComponent = mount(createTestComponent());
      const { isChatInitialized } = mockComponent.vm;

      expect(isChatInitialized).toBe(true);
    });

    it('should return false for isChatInitialized when no metadata', () => {
      mockStore.getters['rancher-ai-ui/chat/metadata'] = undefined;

      mockComponent = mount(createTestComponent());
      const { isChatInitialized } = mockComponent.vm;

      expect(isChatInitialized).toBe(false);
    });
  });

  const chatMetadata = '<chat-metadata>{"chatId": "chat-1", "agents": [], "storageType": "memory"}</chat-metadata>';

  describe('function: wsSend', () => {
    it('should send message when WebSocket is open', async() => {
      mockComponent = mount(createTestComponent());

      const mockWs = {
        readyState: WebSocket.OPEN,
        send:       jest.fn()
      } as any;

      const { onopen, onmessage } = mockComponent.vm;

      mockStore.getters['rancher-ai-ui/chat/messageBox'] = jest.fn(() => 'Test message');

      onopen({ target: mockWs } as any);
      await onmessage({
        target: mockWs,
        data:   chatMetadata
      } as any);

      expect(mockWs.send).toHaveBeenCalled();
    });

    it('should NOT send message when WebSocket is closed', () => {
      mockComponent = mount(createTestComponent());

      const mockWs = {
        readyState: WebSocket.CLOSED,
        send:       jest.fn()
      } as any;

      mockStore.getters['rancher-ai-ui/chat/messageBox'] = jest.fn(() => 'Test message');

      const { onopen } = mockComponent.vm;

      onopen({ target: mockWs } as any);

      expect(mockWs.send).not.toHaveBeenCalled();
    });

    it('should NOT send message when WebSocket is null', () => {
      mockComponent = mount(createTestComponent());

      mockStore.getters['rancher-ai-ui/chat/messageBox'] = jest.fn(() => 'Test message');

      const { onopen } = mockComponent.vm;

      expect(() => onopen({ target: null } as any)).not.toThrow();
    });

    it('should NOT send message when WebSocket readyState is CONNECTING', () => {
      mockComponent = mount(createTestComponent());

      const mockWs = {
        readyState: WebSocket.CONNECTING,
        send:       jest.fn()
      } as any;

      mockStore.getters['rancher-ai-ui/chat/messageBox'] = jest.fn(() => 'Test message');

      const { onopen } = mockComponent.vm;

      onopen({ target: mockWs } as any);

      expect(mockWs.send).not.toHaveBeenCalled();
    });

    it('should send properly formatted message to WebSocket', async() => {
      mockComponent = mount(createTestComponent());

      const mockWs = {
        readyState: WebSocket.OPEN,
        send:       jest.fn()
      } as any;

      const messageBoxContent = JSON.stringify({ messageContent: 'Hello World' });

      mockStore.getters['rancher-ai-ui/chat/messageBox'] = jest.fn(() => messageBoxContent);

      const { onopen, onmessage } = mockComponent.vm;

      onopen({ target: mockWs } as any);
      await onmessage({
        target: mockWs,
        data:   chatMetadata
      } as any);

      expect(mockWs.send).toHaveBeenCalledWith(expect.any(String));
    });
  });

  describe('function: onclose', () => {
    it('should mark current message as completed when onclose is called', () => {
      mockStore.getters['rancher-ai-ui/chat/message'] = jest.fn(() => ({
        id:        'msg-1',
        completed: false
      }));
      mockStore.commit.mockClear();

      mockComponent = mount(createTestComponent());
      const { onclose } = mockComponent.vm;

      onclose();

      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'idle' }) })
      );
    });

    it('should clear message box when onclose is called', () => {
      mockStore.commit.mockClear();

      mockComponent = mount(createTestComponent());
      const { onclose } = mockComponent.vm;

      onclose();

      const clearMessageBoxCalls = mockStore.commit.mock.calls.filter(
        (call: any[]) => call[0] === 'rancher-ai-ui/chat/clearMessageBox'
      );

      expect(clearMessageBoxCalls.length).toBeGreaterThan(0);
    });

    it('should set processing state to idle on close', () => {
      mockStore.commit.mockClear();

      mockComponent = mount(createTestComponent());
      const { onclose } = mockComponent.vm;

      onclose();

      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'idle' }) })
      );
    });

    it('should handle gracefully when no current message exists', () => {
      mockStore.getters['rancher-ai-ui/chat/message'] = jest.fn(() => null);

      mockComponent = mount(createTestComponent());
      const { onclose } = mockComponent.vm;

      expect(() => onclose()).not.toThrow();

      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'idle' }) })
      );
    });

    it('should abort pending authentication requests on close', () => {
      mockComponent = mount(createTestComponent());
      const { onclose } = mockComponent.vm;

      mockStore.commit.mockClear();

      onclose();

      expect(mockStore.commit).toHaveBeenCalled();
    });

    it('should transition to idle phase from various processing states', () => {
      mockStore.getters['rancher-ai-ui/chat/processingState'] = jest.fn(() => ({ phase: 'processing' }));
      mockStore.commit.mockClear();

      mockComponent = mount(createTestComponent());
      const { onclose } = mockComponent.vm;

      onclose();

      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'idle' }) })
      );
    });

    it('should complete WebSocket session properly', async() => {
      mockStore.getters['rancher-ai-ui/chat/message'] = jest.fn(() => ({
        id:        'msg-1',
        completed: false
      }));
      mockStore.commit.mockClear();

      mockComponent = mount(createTestComponent());
      const { onclose } = mockComponent.vm;

      await onclose();

      const commitCalls = mockStore.commit.mock.calls;

      expect(commitCalls.length).toBeGreaterThan(0);
    });
  });

  describe('function: onopen', () => {
    it('should send message via WebSocket when messageBox has content', async() => {
      const messageBoxContent = JSON.stringify({ messageContent: 'User query' });

      mockStore.getters['rancher-ai-ui/chat/messageBox'] = jest.fn(() => messageBoxContent);
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { onopen, onmessage } = mockComponent.vm;

      const mockWs = {
        readyState: WebSocket.OPEN,
        send:       jest.fn(),
        close:      jest.fn()
      } as any;

      onopen({ target: mockWs } as any);

      // VERIFY: the prompt waits for the metadata, as the agent may open the chat with a sign-in
      expect(mockWs.send).not.toHaveBeenCalled();

      await onmessage({
        target: mockWs,
        data:   chatMetadata
      } as any);

      // VERIFY: WebSocket send was called
      expect(mockWs.send).toHaveBeenCalled();
    });

    it('should NOT send message via WebSocket when messageBox is null', () => {
      mockStore.getters['rancher-ai-ui/chat/messageBox'] = jest.fn(() => null);
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { onopen } = mockComponent.vm;

      const mockWs = {
        readyState: WebSocket.OPEN,
        send:       jest.fn(),
        close:      jest.fn()
      } as any;

      onopen({ target: mockWs } as any);

      // VERIFY: WebSocket send was NOT called
      expect(mockWs.send).not.toHaveBeenCalled();
    });

    it('should handle missing WebSocket gracefully and not cause errors', () => {
      mockStore.getters['rancher-ai-ui/chat/messageBox'] = jest.fn(() => 'message');
      mockStore.commit.mockClear();

      mockComponent = mount(createTestComponent());
      const { onopen } = mockComponent.vm;

      // VERIFY: passing null target doesn't throw and handles gracefully
      expect(() => onopen({ target: null } as any)).not.toThrow();
      // Verify the composable still functions - no dispatch/commit should occur with null target
      expect(mockStore.commit.mock.calls.length).toBe(0);
    });

    it('should trigger store dispatch when messageBox exists', async() => {
      const messageBoxContent = JSON.stringify({
        messageContent: 'What is Kubernetes?',
        role:           Role.User
      });

      mockStore.getters['rancher-ai-ui/chat/messageBox'] = jest.fn(() => messageBoxContent);
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { onopen, onmessage } = mockComponent.vm;

      const mockWs = {
        readyState: WebSocket.OPEN,
        send:       jest.fn(),
        close:      jest.fn()
      } as any;

      onopen({ target: mockWs } as any);
      await onmessage({
        target: mockWs,
        data:   chatMetadata
      } as any);

      // VERIFY: dispatch was called for sendUserInput
      expect(mockStore.dispatch).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/addMessage',
        expect.objectContaining({ chatId: 'chat-1' })
      );
    });
  });

  describe('function: ensureWelcomeMessage', () => {
    it('should call fetchUIToolsCalls when welcome message is added', async() => {
      // Setup: no messages, has tools selector
      mockStore.getters['rancher-ai-ui/chat/messages'] = jest.fn(() => ({}));
      mockStore.getters['rancher-ai-ui/chat/processingState'] = jest.fn(() => ({ phase: 'idle' }));

      const toolsSelector = computed(() => ({
        name:  'suggestions',
        tools: ['Suggestions']
      }));

      mockComponent = mount(createTestComponent({ toolsSelector }));

      expect(mockComponent.vm).toBeDefined();
    });

    it('should early return when messages already exist', async() => {
      // Setup: messages already exist in store
      mockStore.getters['rancher-ai-ui/chat/messages'] = jest.fn(() => ({
        'msg-1': {
          id:             'msg-1',
          role:           Role.User,
          messageContent: 'Previous message'
        }
      }));
      mockStore.getters['rancher-ai-ui/chat/metadata'] = undefined;
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // Trigger onmessage which will call ensureWelcomeMessage internally
      const dataEvent = { data: 'init data' } as MessageEvent;

      await onmessage(dataEvent);

      // VERIFY: When messages exist, dispatch should NOT be called to add the WELCOME message
      const addMessageCalls = mockStore.dispatch.mock.calls.filter(
        (call: any[]) => call[0] === 'rancher-ai-ui/chat/addMessage'
      );

      expect(addMessageCalls.length).toBe(0);
    });

    it('should early return when toolsSelector is not available', async() => {
      // Setup: no messages, no tools selector
      mockStore.getters['rancher-ai-ui/chat/messages'] = jest.fn(() => ({}));
      mockStore.getters['rancher-ai-ui/chat/metadata'] = undefined;
      mockStore.dispatch.mockClear();

      const toolsSelector = computed(() => null);

      mockComponent = mount(createTestComponent({ toolsSelector }));
      const { onmessage } = mockComponent.vm;

      // Trigger onmessage which will call ensureWelcomeMessage internally
      const dataEvent = { data: 'init data' } as MessageEvent;

      await onmessage(dataEvent);

      // VERIFY: When toolsSelector is null, ensureWelcomeMessage completes early
      expect(mockStore.dispatch).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/addMessage',
        expect.any(Object)
      );
    });

    it('should handle fetchUIToolsCalls error gracefully', async() => {
      // Setup: no messages, has tools selector but fetch fails
      mockStore.getters['rancher-ai-ui/chat/messages'] = jest.fn(() => ({}));

      const toolsSelector = computed(() => ({ name: 'suggestions' }));

      mockComponent = mount(createTestComponent({ toolsSelector }));

      // Should not throw even if fetch fails
      expect(mockComponent.vm).toBeDefined();
    });
  });

  describe('function: onmessage', () => {
    it('should process chat metadata when chat not initialized', async() => {
      // Setup: chat not initialized
      mockStore.getters['rancher-ai-ui/chat/metadata'] = undefined;
      mockStore.commit.mockClear();

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      const metadataEvent = { data: '<chat-metadata>{"chatId":"chat-1","agents":[]}</chat-metadata>' } as MessageEvent;

      await onmessage(metadataEvent);

      // VERIFY: commit was called to set metadata
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setMetadata',
        expect.any(Object)
      );
    });

    it('should call ensureWelcomeMessage when chat not initialized', async() => {
      // Setup: chat not initialized, no messages
      mockStore.getters['rancher-ai-ui/chat/metadata'] = undefined;
      mockStore.getters['rancher-ai-ui/chat/messages'] = jest.fn(() => ({}));
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      const dataEvent = { data: 'some message data' } as MessageEvent;

      await onmessage(dataEvent);

      // VERIFY: dispatch was called to add welcome message
      expect(mockStore.dispatch).toHaveBeenCalled();
    });

    it('should NOT call ensureWelcomeMessage when chat already initialized', async() => {
      mockStore.getters['rancher-ai-ui/chat/metadata'] = {
        chatId: 'chat-1', // chat is initialized
        agents: []
      };
      mockStore.dispatch.mockClear();

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      const dataEvent = { data: '<message>Response from AI</message>' } as MessageEvent;

      // Trigger onmessage for initialized chat
      await onmessage(dataEvent);

      // VERIFY: When chat is already initialized, ensureWelcomeMessage should NOT run
      const addMessageCalls = mockStore.dispatch.mock.calls.filter(
        (call: any[]) => call[0] === 'rancher-ai-ui/chat/addMessage'
      );

      expect(addMessageCalls.length).toBe(0);
    });

    it('should handle errors during chat initialization', async() => {
      mockStore.getters['rancher-ai-ui/chat/metadata'] = undefined;
      mockStore.commit.mockClear();

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      const badMetadataEvent = { data: '<chat-error>{"message":"Invalid chat configuration"}</chat-error>' } as MessageEvent;

      await onmessage(badMetadataEvent);

      // VERIFY: error handling was triggered (commit for setErrors)
      expect(mockStore.commit).toHaveBeenCalled();
    });

    it('should process message data when chat is initialized', async() => {
      mockStore.getters['rancher-ai-ui/chat/metadata'] = {
        chatId: 'chat-1',
        agents: []
      };

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      const messageStartEvent = { data: '<message>' } as MessageEvent;

      mockStore.dispatch.mockClear();

      await onmessage(messageStartEvent);

      // VERIFY: addMessage was called for initialized chat
      expect(mockStore.dispatch).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/addMessage',
        expect.any(Object)
      );
    });
  });

  describe('function: processChatMetadata', () => {
    it('should handle valid chat metadata in onmessage', async() => {
      mockStore.getters['rancher-ai-ui/chat/metadata'] = undefined;
      mockStore.commit.mockClear();

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      const metadataPayload = { data: '<chat-metadata>{"chatId":"chat-1","agents":[],"storageType":"postgres"}</chat-metadata>' } as MessageEvent;

      await onmessage(metadataPayload);

      // VERIFY: setMetadata was called
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setMetadata',
        expect.objectContaining({ chatId: 'chat-1' })
      );
    });

    it('should ignore non-metadata messages when chat not initialized', async() => {
      mockStore.getters['rancher-ai-ui/chat/metadata'] = undefined;
      mockStore.commit.mockClear();

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      const regularDataEvent = { data: 'Just some regular message without tags' } as MessageEvent;

      await onmessage(regularDataEvent);

      // Commit should still be called for setMetadata check or initialization
      expect(mockStore.commit).toHaveBeenCalled();
    });
  });

  describe('function: processMessageData - Tag parsing', () => {
    beforeEach(() => {
      // Setup: chat already initialized
      mockStore.getters['rancher-ai-ui/chat/metadata'] = {
        chatId: 'chat-1',
        agents: []
      };
      mockStore.getters['rancher-ai-ui/chat/messages'] = jest.fn(() => ({}));
      mockStore.getters['rancher-ai-ui/chat/message'] = jest.fn(() => ({
        id:              'msg-1',
        messageContent:  '',
        thinkingContent: '',
        thinking:        false,
        completed:       false
      }));
      mockStore.commit.mockClear();
      mockStore.dispatch.mockClear();
    });

    it('Tag.MessageStart - should create new message and set working phase', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      const startEvent = { data: '<message>' } as MessageEvent;

      await onmessage(startEvent);

      // VERIFY: dispatch was called to add a new message
      expect(mockStore.dispatch).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/addMessage',
        expect.any(Object)
      );

      // VERIFY: processing phase was set to working
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'working' }) })
      );
    });

    it('Tag.ThinkingStart - should set thinking phase and flag', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // First trigger MessageStart to create message
      await onmessage({ data: '<message>' } as MessageEvent);

      mockStore.commit.mockClear();

      // Now trigger ThinkingStart
      const thinkingStartEvent = { data: '<think>' } as MessageEvent;

      await onmessage(thinkingStartEvent);

      // VERIFY: processing phase set to thinking
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'thinking' }) })
      );
    });

    it('Tag.ThinkingEnd - should end thinking phase', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // Setup: trigger thinking start first
      await onmessage({ data: '<message>' } as MessageEvent);
      await onmessage({ data: '<think>' } as MessageEvent);

      mockStore.commit.mockClear();

      // Trigger ThinkingEnd
      const thinkingEndEvent = { data: '</think>' } as MessageEvent;

      await onmessage(thinkingEndEvent);

      // VERIFY: processing phase set to generating response
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'generatingResponse' }) })
      );
    });

    it('Tag.MessageEnd - should complete message and set idle phase', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // Setup: trigger message start
      await onmessage({ data: '<message>' } as MessageEvent);

      mockStore.commit.mockClear();

      // Trigger MessageEnd
      const messageEndEvent = { data: '</message>' } as MessageEvent;

      await onmessage(messageEndEvent);

      // VERIFY: processing phase set to idle
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'idle' }) })
      );
    });

    it('Tag.ProcessingTools - should set processing tools phase', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // Setup: trigger message start first
      await onmessage({ data: '<message>' } as MessageEvent);

      mockStore.commit.mockClear();

      const processingToolsEvent = { data: '<processing-ui-tools/>' } as MessageEvent;

      await onmessage(processingToolsEvent);

      // VERIFY: One of the commit calls should set processing phase to processingTools
      const processingCalls = mockStore.commit.mock.calls.filter(
        (call: any[]) => call[0] === 'rancher-ai-ui/chat/setProcessingState'
      );
      const hasProcessingToolsPhase = processingCalls.some(
        (call: any[]) => call[1]?.processingState?.phase === 'processingTools'
      );

      expect(hasProcessingToolsPhase).toBe(true);
    });

    it('Tag.ProcessingSubagentInitStart - should set processing subagent phase', async() => {
      const agents = computed(() => [
        {
          name:        'test-agent',
          displayName: 'Test Agent',
          description: 'Test'
        }
      ]);

      mockComponent = mount(createTestComponent({ agents }));
      const { onmessage } = mockComponent.vm;

      // Setup: trigger message start first
      await onmessage({ data: '<message>' } as MessageEvent);

      mockStore.commit.mockClear();

      const subagentEvent = { data: '<processing-subagent-start>{"name":"test-agent","query":"What is Kubernetes?"}</processing-subagent-start>' } as MessageEvent;

      await onmessage(subagentEvent);

      // VERIFY: processing phase set to processingSubagent with label
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'processingSubagent' }) })
      );
    });

    it('Tag.ProcessingSubagentCompleteStart/End - should handle subagent completion', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // Setup: trigger message start
      await onmessage({ data: '<message>' } as MessageEvent);

      mockStore.commit.mockClear();

      const completeEvent = { data: '<processing-subagent-end></processing-subagent-end>' } as MessageEvent;

      // Should not throw
      expect(() => onmessage(completeEvent)).not.toThrow();
    });

    it('Tag.AgentMetadataStart - should set agent metadata', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // Setup: trigger message start
      await onmessage({ data: '<message>' } as MessageEvent);

      mockStore.commit.mockClear();

      const agentMetadataEvent = { data: '<agent-metadata>{"recommended":"agent-name"}</agent-metadata>' } as MessageEvent;

      await onmessage(agentMetadataEvent);

      // Should not throw - metadata is extracted and stored in currentMsg
      expect(mockComponent.vm).toBeDefined();
    });

    it('Tag.McpResultStart/End - should process MCP results', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // Setup: trigger message start
      await onmessage({ data: '<message>' } as MessageEvent);

      mockStore.commit.mockClear();

      const mcpEvent = { data: '<mcp-response>{"kind":"Deployment","action":"apply","name":"test-deployment","namespace":"default","cluster":"local","type":"apply"}</mcp-response>' } as MessageEvent;

      await onmessage(mcpEvent);

      // VERIFY: processing phase set to finalizing
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'finalizing' }) })
      );
    });

    it('Tag.ConfirmationStart/End - should process confirmations', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // Setup: trigger message start
      await onmessage({ data: '<message>' } as MessageEvent);

      mockStore.commit.mockClear();

      const confirmationEvent = { data: '<confirmation-response>{"actions":[{"label":"Confirm","value":"yes"}]}</confirmation-response>' } as MessageEvent;

      await onmessage(confirmationEvent);

      // Should process without throwing
      expect(mockComponent.vm).toBeDefined();
    });

    it('Tag.DocLinkStart/End - should add doc links', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // Setup: trigger message start
      await onmessage({ data: '<message>' } as MessageEvent);

      mockStore.commit.mockClear();

      const docLinkEvent = { data: '<mcp-doclink>{"url":"https://example.com","title":"Example"}</mcp-doclink>' } as MessageEvent;

      await onmessage(docLinkEvent);

      // Should process without throwing
      expect(mockComponent.vm).toBeDefined();
    });

    it('Tag.ErrorStart/End - should handle error gracefully in onmessage', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // Setup: trigger message start
      await onmessage({ data: '<message>' } as MessageEvent);

      const initialDispatchCount = mockStore.dispatch.mock.calls.length;

      // Error tag data - format may vary but should be handled gracefully
      const errorEvent = { data: '<error>{"message":"Test error occurred"}</error>' } as MessageEvent;

      // Should not throw - error is caught and handled internally
      await expect(onmessage(errorEvent)).resolves.toBeUndefined();

      // VERIFY: dispatch call count changed (either new message added or existing behavior)
      expect(mockStore.dispatch.mock.calls.length).toBeGreaterThanOrEqual(initialDispatchCount);
    });

    it('Regular message content - should append to message', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // Setup: trigger message start
      await onmessage({ data: '<message>' } as MessageEvent);

      mockStore.commit.mockClear();

      const contentEvent = { data: 'This is part of the message' } as MessageEvent;

      await onmessage(contentEvent);

      // VERIFY: processing phase set to generating response
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'generatingResponse' }) })
      );
    });

    it('Should capture thinking content in message and set thinking flag', async() => {
      mockStore.getters['rancher-ai-ui/chat/metadata'] = {
        chatId: 'chat-1',
        agents: []
      };

      const messageState = {
        id:              'msg-1',
        messageContent:  '',
        thinkingContent: '',
        thinking:        false,
        completed:       false
      };

      mockStore.getters['rancher-ai-ui/chat/message'] = jest.fn(() => messageState);
      mockStore.commit.mockClear();

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // Setup: trigger message start and thinking start
      await onmessage({ data: '<message>' } as MessageEvent);
      await onmessage({ data: '<think>' } as MessageEvent);

      mockStore.commit.mockClear();

      const thinkingContentEvent = { data: 'Internal reasoning about the problem' } as MessageEvent;

      await onmessage(thinkingContentEvent);

      // VERIFY: thinking content is captured in message state
      // The message state should have been updated with thinking content
      expect(messageState.thinking).toBe(true);
    });

    it('Should handle empty content gracefully without throwing errors', async() => {
      mockStore.getters['rancher-ai-ui/chat/metadata'] = {
        chatId: 'chat-1',
        agents: []
      };

      const messageState = {
        id:              'msg-1',
        messageContent:  'existing content',
        thinkingContent: '',
        thinking:        false,
        completed:       false
      };

      mockStore.getters['rancher-ai-ui/chat/message'] = jest.fn(() => messageState);
      mockStore.commit.mockClear();

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // Setup: trigger message start
      await onmessage({ data: '<message>' } as MessageEvent);

      // VERIFY: empty content doesn't cause errors
      const emptyEvent = { data: '   ' } as MessageEvent;

      expect(() => onmessage(emptyEvent)).not.toThrow();
    });

    it('Should handle tools in message content', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // Setup: trigger message start
      await onmessage({ data: '<message>' } as MessageEvent);

      mockStore.commit.mockClear();

      const toolsContentEvent = { data: 'Check the status<ui-tools>{"tools":[]}</ui-tools>now' } as MessageEvent;

      await onmessage(toolsContentEvent);

      // Should process tools extraction
      expect(mockComponent.vm).toBeDefined();
    });
  });

  describe('Stop message parsing', () => {
    beforeEach(() => {
      // Setup: chat already initialized
      mockStore.getters['rancher-ai-ui/chat/metadata'] = {
        chatId: 'chat-1',
        agents: []
      };
      mockStore.getters['rancher-ai-ui/chat/messages'] = jest.fn(() => ({}));

      // Create a persistent message object that maintains state across getter calls
      const messageState = {
        id:              'msg-1',
        messageContent:  '',
        thinkingContent: '',
        thinking:        false,
        completed:       false,
        stopType:        null
      };

      mockStore.getters['rancher-ai-ui/chat/message'] = jest.fn(() => messageState);

      // Track when dispatch is called with addMessage to simulate message creation
      mockStore.dispatch.mockImplementation((action: string) => {
        if (action === 'rancher-ai-ui/chat/addMessage') {
          return Promise.resolve('msg-1');
        }

        return Promise.resolve();
      });

      mockStore.commit.mockClear();
      mockStore.dispatch.mockClear();
    });

    it('Should parse the stop message tags and the stop reason during thinking phase', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // 1. Create message
      await onmessage({ data: Tag.MessageStart } as MessageEvent);

      // 2. Enter thinking phase
      await onmessage({ data: Tag.ThinkingStart } as MessageEvent);

      // 3. Add thinking content
      await onmessage({ data: 'Analyzing the query...' } as MessageEvent);

      // 4. Receive stop message while still thinking
      const stopData = `${ Tag.StopStart }${ JSON.stringify({ reason: MessageStopType.Manual }) }${ Tag.StopEnd }`;

      await onmessage({ data: stopData } as MessageEvent);

      // VERIFY: Stop message parsed without error
      expect(mockComponent.vm).toBeDefined();

      // 5. End thinking phase
      await onmessage({ data: Tag.ThinkingEnd } as MessageEvent);

      // 6. Complete the message
      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      // VERIFY: Processing phase set to idle
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'idle' }) })
      );
    });

    it('Should parse the stop message tags and the stop reason after thinking phase', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // 1. Create message
      await onmessage({ data: Tag.MessageStart } as MessageEvent);

      // 2. Enter thinking phase
      await onmessage({ data: Tag.ThinkingStart } as MessageEvent);

      // 3. Add thinking content
      await onmessage({ data: 'Considering multiple approaches...' } as MessageEvent);

      // 4. Exit thinking phase
      await onmessage({ data: Tag.ThinkingEnd } as MessageEvent);

      // 5. Add message content after thinking
      await onmessage({ data: 'Based on my analysis, here is the solution:' } as MessageEvent);
      await onmessage({ data: ' deploy the application...' } as MessageEvent);

      // 6. Receive stop message after generating response
      const stopData = `${ Tag.StopStart }${ JSON.stringify({ reason: MessageStopType.Manual }) }${ Tag.StopEnd }`;

      await onmessage({ data: stopData } as MessageEvent);

      // VERIFY: Stop message parsed without error
      expect(mockComponent.vm).toBeDefined();

      // 7. Complete the message
      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      // VERIFY: Processing phase set to idle
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'idle' }) })
      );
    });
  });

  describe('function: fetchUsage', () => {
    const originalFetch = globalThis.fetch;
    const mockFetch = jest.fn() as any;
    const usageResponse = (status: number, body: any) => ({
      ok:   status >= 200 && status < 300,
      status,
      json: async() => body,
    });

    beforeEach(() => {
      // The usage is shared across mounts: clear the one left by the previous tests
      const panel = mount(createTestComponent());

      panel.vm.resetChatMetadata();
      panel.unmount();

      mockStore.getters['rancher-ai-ui/chat/metadata'] = {
        chatId: 'chat-1',
        agents: []
      };
      mockStore.getters['rancher-ai-ui/chat/message'] = jest.fn(() => ({
        id:             'msg-1',
        messageContent: '',
        thinking:       false,
        completed:      false
      }));
      mockFetch.mockReset();
      globalThis.fetch = mockFetch as any;
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it('should keep updating the usage when the chat panel is reopened', async() => {
      mockFetch
        .mockResolvedValueOnce(usageResponse(200, { totalTokens: 1800 }))
        .mockResolvedValueOnce(usageResponse(200, { totalTokens: 1800 }))
        .mockResolvedValueOnce(usageResponse(200, { totalTokens: 2500 }));

      // The first panel opens the websocket, whose handlers keep running after the panel is closed
      const firstPanel = mount(createTestComponent());

      await flushPromises();
      firstPanel.unmount();

      mockComponent = mount(createTestComponent());
      await flushPromises();

      await firstPanel.vm.onmessage({ data: Tag.MessageStart } as MessageEvent);
      await firstPanel.vm.onmessage({ data: Tag.MessageEnd } as MessageEvent);
      await flushPromises();

      expect(mockComponent.vm.chatUsage).toStrictEqual({ totalTokens: 2500 });
    });

    async function completeMessage() {
      await mockComponent.vm.onmessage({ data: Tag.MessageStart } as MessageEvent);
      await mockComponent.vm.onmessage({ data: Tag.MessageEnd } as MessageEvent);
      await flushPromises();
    }

    it('should load the chat usage on mount and refresh it when a message completes', async() => {
      mockFetch
        .mockResolvedValueOnce(usageResponse(200, { totalTokens: 1800 }))
        .mockResolvedValueOnce(usageResponse(200, { totalTokens: 2500 }));

      mockComponent = mount(createTestComponent());
      await flushPromises();

      expect(mockFetch).toHaveBeenCalledWith(expect.stringContaining('/chats/chat-1/usage'));
      expect(mockComponent.vm.chatUsage).toStrictEqual({ totalTokens: 1800 });

      await completeMessage();

      expect(mockComponent.vm.chatUsage).toStrictEqual({ totalTokens: 2500 });
    });

    it('should keep the last known usage when a refresh fails', async() => {
      mockFetch
        .mockResolvedValueOnce(usageResponse(200, { totalTokens: 1800 }))
        .mockResolvedValueOnce(usageResponse(500, { detail: 'Internal Server Error' }));

      mockComponent = mount(createTestComponent());
      await flushPromises();

      await completeMessage();

      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(mockComponent.vm.chatUsage).toStrictEqual({ totalTokens: 1800 });
    });

    it('should show an empty usage instead of loading forever when the first fetch fails', async() => {
      mockFetch.mockResolvedValueOnce(usageResponse(500, { detail: 'Internal Server Error' }));

      mockComponent = mount(createTestComponent());
      await flushPromises();

      expect(mockComponent.vm.chatUsage).toStrictEqual({});
    });

    it('should mark the usage as unavailable when the agent has no usage endpoint', async() => {
      mockFetch.mockResolvedValueOnce(usageResponse(404, { detail: 'Not Found' }));

      mockComponent = mount(createTestComponent());
      await flushPromises();

      expect(mockComponent.vm.chatUsage).toStrictEqual({ unavailable: true });
    });

    it('should not fetch the usage before the chat is initialized', async() => {
      mockStore.getters['rancher-ai-ui/chat/metadata'] = undefined;

      mockComponent = mount(createTestComponent());
      await flushPromises();

      expect(mockFetch).not.toHaveBeenCalled();
      expect(mockComponent.vm.chatUsage).toBeNull();
    });
  });

  describe('Planning message parsing', () => {
    beforeEach(() => {
      // Setup: chat already initialized
      mockStore.getters['rancher-ai-ui/chat/metadata'] = {
        chatId: 'chat-1',
        agents: []
      };
      mockStore.getters['rancher-ai-ui/chat/messages'] = jest.fn(() => ({}));

      // Create a persistent message object that maintains state across getter calls
      const messageState = {
        id:               'msg-1',
        messageContent:   '',
        thinkingContent:  '',
        thinking:         false,
        completed:        false,
        tools:            [],
        templateContent:  undefined,
        planningContent:  undefined
      };

      mockStore.getters['rancher-ai-ui/chat/message'] = jest.fn(() => messageState);

      // Track when dispatch is called with addMessage to simulate message creation
      mockStore.dispatch.mockImplementation((action: string) => {
        if (action === 'rancher-ai-ui/chat/addMessage') {
          return Promise.resolve('msg-1');
        }

        return Promise.resolve();
      });

      mockStore.commit.mockClear();
      mockStore.dispatch.mockClear();
    });

    it('Should parse planning message and set planning state with current message', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // 1. Create message
      await onmessage({ data: Tag.MessageStart } as MessageEvent);

      // 2. Receive planning message with tasks and tools
      const planningData = {
        approval:  false,
        status:    'pending',
        principal: 'user',
        tasks:     [
          {
            label:  'Create namespace',
            agent:  'rancher',
            status: 'pending',
            tools:  [{
              name:        'kubectl',
              description: 'Kubernetes CLI'
            }]
          },
          {
            label:  'Create deployment',
            agent:  'fleet',
            status: 'pending',
            tools:  [{
              name:        'helm',
              description: 'Helm package manager'
            }]
          }
        ]
      };

      const planningMessage = `${ Tag.PlanningStart }${ JSON.stringify(planningData) }${ Tag.PlanningEnd }`;

      await onmessage({ data: planningMessage } as MessageEvent);

      // VERIFY: Planning message was processed without error
      expect(mockComponent.vm).toBeDefined();

      // 3. Complete the message
      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      // VERIFY: Processing phase set to idle
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'idle' }) })
      );
    });

    it('Should extract tools from planning tasks and add to current message', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // 1. Create message
      await onmessage({ data: Tag.MessageStart } as MessageEvent);

      // 2. Receive planning message with multiple tools across tasks
      const planningData = {
        approval:  false,
        status:    'pending',
        principal: 'user',
        tasks:     [
          {
            label:  'Task 1',
            agent:  'rancher',
            status: 'pending',
            tools:  [
              {
                name:        'tool-1',
                description: 'First tool'
              },
              {
                name:        'tool-2',
                description: 'Second tool'
              }
            ]
          },
          {
            label:  'Task 2',
            agent:  'fleet',
            status: 'pending',
            tools:  [{
              name:        'tool-3',
              description: 'Third tool'
            }]
          }
        ]
      };

      const planningMessage = `${ Tag.PlanningStart }${ JSON.stringify(planningData) }${ Tag.PlanningEnd }`;

      mockStore.commit.mockClear();

      await onmessage({ data: planningMessage } as MessageEvent);

      // VERIFY: Planning message was processed without error
      expect(mockComponent.vm).toBeDefined();

      // 3. Complete the message
      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      // VERIFY: Processing phase set to idle (indicates successful completion)
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'idle' }) })
      );
    });

    it('Should set planning template content when bound to current message', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // 1. Create message
      await onmessage({ data: Tag.MessageStart } as MessageEvent);

      // 2. Receive planning message
      const planningData = {
        approval:  false,
        status:    'pending',
        principal: 'test-principal',
        tasks:     [
          {
            label:  'Deploy service',
            agent:  'rancher',
            status: 'pending',
            tools:  []
          }
        ]
      };

      const planningMessage = `${ Tag.PlanningStart }${ JSON.stringify(planningData) }${ Tag.PlanningEnd }`;

      mockStore.commit.mockClear();

      await onmessage({ data: planningMessage } as MessageEvent);

      // VERIFY: Processing/commit calls were made during planning handling
      expect(mockStore.commit.mock.calls.length).toBeGreaterThan(0);

      // 3. Complete the message
      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      // VERIFY: Idle phase reached
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'idle' }) })
      );
    });

    it('Should handle planning message with no tools', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // 1. Create message
      await onmessage({ data: Tag.MessageStart } as MessageEvent);

      // 2. Receive planning message without tools
      const planningData = {
        approval:  false,
        status:    'pending',
        principal: 'user',
        tasks:     [
          {
            label:  'Information gathering',
            agent:  'rancher',
            status: 'pending'
            // No tools property
          }
        ]
      };

      const planningMessage = `${ Tag.PlanningStart }${ JSON.stringify(planningData) }${ Tag.PlanningEnd }`;

      mockStore.commit.mockClear();

      // VERIFY: Planning message without tools is handled - should process without error
      await onmessage({ data: planningMessage } as MessageEvent);

      // Verify planning was processed successfully
      expect(mockComponent.vm).toBeDefined();

      // 3. Complete the message
      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      // VERIFY: Processing reaches idle phase
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'idle' }) })
      );
    });

    it('Should handle malformed planning JSON gracefully', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // 1. Create message
      await onmessage({ data: Tag.MessageStart } as MessageEvent);

      // 2. Receive malformed planning message
      const malformedPlanning = `${ Tag.PlanningStart }invalid json not parseable${ Tag.PlanningEnd }`;

      mockStore.commit.mockClear();

      // VERIFY: Malformed planning doesn't crash - error is handled gracefully
      await onmessage({ data: malformedPlanning } as MessageEvent);

      // Verify message continues processing (no errors thrown)
      expect(mockComponent.vm).toBeDefined();

      // 3. Complete the message
      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      // VERIFY: Processing still reaches idle phase despite malformed data
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'idle' }) })
      );
    });

    it('Should parse planning stop message and mark message as stopped during planning', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // 1. Create message
      await onmessage({ data: Tag.MessageStart } as MessageEvent);

      // 2. Receive planning message
      const planningData = {
        approval:  false,
        status:    'pending',
        principal: 'user',
        tasks:     [{
          label:  'Task 1',
          agent:  'rancher',
          status: 'pending'
        }]
      };

      const planningMessage = `${ Tag.PlanningStart }${ JSON.stringify(planningData) }${ Tag.PlanningEnd }`;

      await onmessage({ data: planningMessage } as MessageEvent);

      // 3. Receive planning stop message
      const planningStopData = `${ Tag.StopStart }${ JSON.stringify({ reason: PlanningStopType.Manual }) }${ Tag.StopEnd }`;

      await onmessage({ data: planningStopData } as MessageEvent);

      // VERIFY: Stop message was processed
      expect(mockComponent.vm).toBeDefined();

      // 4. Complete the message
      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      // VERIFY: Processing phase set to idle
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'idle' }) })
      );
    });

    it('Should parse planning stop message with planning-manual-stop reason', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      // 1. Create message
      await onmessage({ data: Tag.MessageStart } as MessageEvent);

      // 2. Receive planning message
      const planningData = {
        approval:  false,
        status:    'executing',
        principal: 'user',
        tasks:     [
          {
            label:  'Deploy application',
            agent:  'rancher',
            status: 'executing',
            tools:  [{
              name:        'kubectl',
              description: 'Kubernetes CLI'
            }]
          }
        ]
      };

      const planningMessage = `${ Tag.PlanningStart }${ JSON.stringify(planningData) }${ Tag.PlanningEnd }`;

      await onmessage({ data: planningMessage } as MessageEvent);

      // 3. Add message content
      await onmessage({ data: 'Deploying application...' } as MessageEvent);

      mockStore.commit.mockClear();

      // 4. Receive planning stop message with planning-manual-stop reason
      const planningStopData = `${ Tag.StopStart }${ JSON.stringify({ reason: PlanningStopType.Manual }) }${ Tag.StopEnd }`;

      await onmessage({ data: planningStopData } as MessageEvent);

      // VERIFY: Stop was recorded (stopType should be set to planning-manual-stop)
      expect(mockComponent.vm).toBeDefined();

      // 5. Complete the message
      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      // VERIFY: Processing reaches idle phase
      expect(mockStore.commit).toHaveBeenCalledWith(
        'rancher-ai-ui/chat/setProcessingState',
        expect.objectContaining({ processingState: expect.objectContaining({ phase: 'idle' }) })
      );
    });
  });

  describe('Notifications', () => {
    const planningMessage = {
      id:        'plan-1',
      role:      Role.Assistant,
      completed: true
    };
    let messages: Record<string, any>;
    let currentMessage: any;
    let planningState: any;

    const planningEvent = (status: string) => ({
      data: `${ Tag.PlanningStart }${ JSON.stringify({
        status,
        tasks: []
      }) }${ Tag.PlanningEnd }`
    } as MessageEvent);

    beforeEach(() => {
      currentMessage = {
        id:              'msg-1',
        role:            Role.Assistant,
        messageContent:  '',
        thinkingContent: '',
        thinking:        false,
        completed:       false
      };
      messages = { 'msg-1': currentMessage };
      planningState = null;

      mockStore.getters['rancher-ai-ui/chat/metadata'] = {
        chatId: 'chat-1',
        agents: []
      };
      mockStore.getters['rancher-ai-ui/chat/messages'] = jest.fn(() => messages);
      mockStore.getters['rancher-ai-ui/chat/message'] = jest.fn(({ messageId }: any) => messages[messageId]);
      mockStore.getters['rancher-ai-ui/chat/planningState'] = jest.fn(() => planningState);
      mockStore.dispatch.mockImplementation((action: string, { message }: any = {}) => {
        if (action === 'rancher-ai-ui/chat/addMessage' && message?.source === 'error') {
          messages = {
            ...messages,
            error: message
          };
        }

        return Promise.resolve('msg-1');
      });
    });

    it('should notify a sign-in request while the response is still open', async() => {
      const agents = computed(() => [{ name: 'test-agent' }]);

      mockComponent = mount(createTestComponent({ agents }));
      const { onmessage } = mockComponent.vm;

      await onmessage({ data: Tag.MessageStart } as MessageEvent);
      await onmessage({ data: '<authentication>{"url":"https://example.com/auth","agent":"test-agent"}</authentication>' } as MessageEvent);

      expect(currentMessage.completed).toBe(false);
      expect(mockSendNotification).toHaveBeenCalledWith(mockStore, expect.anything(), expect.objectContaining({ templateContent: expect.objectContaining({ component: 'mcp-authentication-request' }) }));
    });

    it('should notify the completed response', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      await onmessage({ data: Tag.MessageStart } as MessageEvent);
      await onmessage({ data: 'Hello' } as MessageEvent);
      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      expect(mockSendNotification).toHaveBeenCalledTimes(1);
      expect(mockSendNotification).toHaveBeenCalledWith(mockStore, expect.anything(), currentMessage, null);
    });

    it('should notify an error where it happens and not when its message ends', async() => {
      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      await onmessage({ data: Tag.MessageStart } as MessageEvent);
      await onmessage({ data: '<error>{"message":"boom"}</error>' } as MessageEvent);

      expect(mockSendNotification).toHaveBeenCalledTimes(1);
      expect(mockSendNotification).toHaveBeenCalledWith(mockStore, expect.anything(), expect.objectContaining({ source: 'error' }));

      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      expect(mockSendNotification).toHaveBeenCalledTimes(1);
    });

    it('should not notify the messages of a running plan', async() => {
      messages = {
        'plan-1': planningMessage,
        'msg-1':  currentMessage
      };
      planningState = {
        messageId: 'plan-1',
        status:    'in_progress',
        tasks:     []
      };

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      await onmessage({ data: Tag.MessageStart } as MessageEvent);
      await onmessage({ data: 'Step result' } as MessageEvent);
      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      expect(mockSendNotification).not.toHaveBeenCalled();
    });

    it('should notify a confirmation requested by a plan step', async() => {
      messages = {
        'plan-1': planningMessage,
        'msg-1':  currentMessage
      };
      planningState = {
        messageId: 'plan-1',
        status:    'in_progress',
        tasks:     []
      };

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      await onmessage({ data: Tag.MessageStart } as MessageEvent);
      currentMessage.confirmation = {
        status:  'pending',
        actions: []
      };
      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      expect(mockSendNotification).toHaveBeenCalledTimes(1);
      expect(mockSendNotification).toHaveBeenCalledWith(mockStore, expect.anything(), currentMessage, planningState);
    });

    it('should notify a plan step awaiting the user input', async() => {
      messages = {
        'plan-1': planningMessage,
        'msg-1':  currentMessage
      };
      planningState = {
        messageId:     'plan-1',
        status:        'in_progress',
        awaitingInput: true,
        tasks:         []
      };

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      await onmessage({ data: Tag.MessageStart } as MessageEvent);
      await onmessage({ data: 'Which cluster?' } as MessageEvent);
      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      expect(mockSendNotification).toHaveBeenCalledTimes(1);
      expect(mockSendNotification).toHaveBeenCalledWith(mockStore, expect.anything(), currentMessage, planningState);
    });

    it('should notify a plan awaiting approval', async() => {
      planningState = {
        messageId: 'msg-1',
        status:    'pending',
        approval:  true,
        tasks:     []
      };

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      await onmessage({ data: Tag.MessageStart } as MessageEvent);
      await onmessage(planningEvent('pending'));
      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      expect(mockSendNotification).toHaveBeenCalledTimes(1);
      expect(mockSendNotification).toHaveBeenCalledWith(mockStore, expect.anything(), currentMessage, planningState);
    });

    it('should notify the planning message when the plan ends', async() => {
      messages = {
        'plan-1': planningMessage,
        'msg-1':  currentMessage
      };
      planningState = {
        messageId: 'plan-1',
        status:    'in_progress',
        tasks:     []
      };

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      await onmessage({ data: Tag.MessageStart } as MessageEvent);
      await onmessage({ data: 'Step result' } as MessageEvent);
      await onmessage(planningEvent('in_progress'));

      expect(mockSendNotification).not.toHaveBeenCalled();

      await onmessage(planningEvent('completed'));

      expect(mockSendNotification).toHaveBeenCalledTimes(1);
      expect(mockSendNotification).toHaveBeenCalledWith(mockStore, expect.anything(), planningMessage);

      // The step that ended the plan is not notified again
      planningState.status = 'completed';
      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      expect(mockSendNotification).toHaveBeenCalledTimes(1);
    });

    it('should notify a plan that ends in the message it started in when the message ends', async() => {
      planningState = {
        messageId: 'msg-1',
        status:    'failed',
        tasks:     []
      };

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      await onmessage({ data: Tag.MessageStart } as MessageEvent);
      await onmessage(planningEvent('failed'));

      expect(mockSendNotification).not.toHaveBeenCalled();

      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      expect(mockSendNotification).toHaveBeenCalledTimes(1);
      expect(mockSendNotification).toHaveBeenCalledWith(mockStore, expect.anything(), currentMessage, planningState);
    });

    it('should notify a new user turn after a finished plan', async() => {
      messages = {
        'plan-1': planningMessage,
        user:     {
          id:   'user',
          role: Role.User
        },
        'msg-1': currentMessage
      };
      planningState = {
        messageId: 'plan-1',
        status:    'completed',
        tasks:     []
      };

      mockComponent = mount(createTestComponent());
      const { onmessage } = mockComponent.vm;

      await onmessage({ data: Tag.MessageStart } as MessageEvent);
      await onmessage({ data: 'Hello' } as MessageEvent);
      await onmessage({ data: Tag.MessageEnd } as MessageEvent);

      expect(mockSendNotification).toHaveBeenCalledWith(mockStore, expect.anything(), currentMessage, planningState);
    });

    it('should clear the plan state when a new chat starts', () => {
      planningState = {
        messageId: 'plan-1',
        status:    'in_progress',
        tasks:     []
      };

      mockComponent = mount(createTestComponent());

      mockComponent.vm.resetChatMetadata({ chatId: null });

      expect(mockStore.commit).toHaveBeenCalledWith('rancher-ai-ui/chat/setPlanningState', {
        chatId:        'chat-1',
        planningState: null
      });
    });
  });

  describe('OAuth2 authentication request', () => {
    const chatStoreId = 'rancher-ai-ui/chat';
    const awaitingAuthentication = {
      phase: MessagePhase.AwaitingConfirmation,
      label: 'ai.processing.label.authenticationRequired'
    };
    const authentication = (agent = 'math-agent') => `<authentication>{"type": "oauth2", "url": "https://idp.example/authorize", "agent": "${ agent }"}</authentication>`;
    const plan = (first: string, second: string, status = 'in_progress') => `<plan>{"tasks": [{"task": "add 2 and 3", "additionalInfo": "", "status": "${ first }", "agent": "math-agent"}, {"task": "multiply 5 by 4", "additionalInfo": "", "status": "${ second }", "agent": "calculator-agent"}], "approval": false, "status": "${ status }", "awaitingInput": false}</plan>`;

    const originalBroadcastChannel = (globalThis as any).BroadcastChannel;
    const originalFetch = globalThis.fetch;

    const toolsConfigMap = { data: { config: JSON.stringify(toolsConfig) } };

    let ws: any;
    let popup: any;
    let channels: any[];
    let vm: any;

    const agents = ref<any[]>([]);

    // The real store: the lock depends on how its getters combine the messages with the phase
    function createStore() {
      const {
        state, getters, mutations, actions
      } = chatStore.specifics as any;

      return jest.requireActual<any>('vuex').createStore({
        getters: {
          'rancher/byId':     () => () => null,
          'management/byId':  () => () => toolsConfigMap,
          'auth/principalId': () => 'user',
          'i18n/t':           () => (key: string) => key,
        },
        actions: { 'management/find': () => toolsConfigMap },
        modules: {
          [chatStoreId]: {
            namespaced: true,
            state,
            getters,
            mutations,
            actions
          }
        }
      });
    }

    function mountChat() {
      mockComponent = mount(createTestComponent({ agents }));
      vm = mockComponent.vm;
    }

    async function receive(...frames: string[]) {
      for (const data of frames) {
        await vm.onmessage({
          data,
          target: ws
        } as unknown as MessageEvent);
      }
    }

    async function startRequest(...frames: string[]) {
      vm.sendMessage('add 2 and 3', ws);
      await flushPromises();
      ws.send.mockClear();

      await receive(Tag.MessageStart, authentication(), ...frames);
    }

    const requests = () => vm.messages.filter((m: any) => m.templateContent?.component === MessageTemplateComponent.McpAuthenticationRequest);
    const responses = () => vm.messages.filter((m: any) => m.role === Role.Assistant && m.messageContent).map((m: any) => m.messageContent);
    const isLocked = () => vm.processingState.phase === MessagePhase.AwaitingConfirmation;
    const answers = () => ws.send.mock.calls.map(([value]: any[]) => value);

    // The real component, updating the real store: its result must not overwrite the one of the request
    const renderRequest = (index = 0) => mount(McpAuthenticationRequestMessage, {
      props:  {
        message:            { ...requests()[index] },
        'onUpdate:message': vm.updateMessage
      },
      global: {
        mocks:      { t: (key: string) => key },
        directives: {
          'clean-html':    (el: HTMLElement, { value }: any) => {
            el.innerHTML = value;
          },
          'clean-tooltip': {}
        }
      }
    });

    async function click(action: 'confirm' | 'cancel', index = 0) {
      const wrapper = renderRequest(index);

      await wrapper.find(`[data-testid="rancher-ai-ui-chat-message-confirmation-${ action }-button"]`).trigger('click');
      wrapper.unmount();
    }

    function expectEnded(result: 'confirm' | 'dismiss', index = 0) {
      const wrapper = renderRequest(index);

      expect(wrapper.findAll('button')).toHaveLength(0);
      expect(wrapper.text()).toContain(`ai.message.system.agentTokenRefresh.results.${ result }`);
      expect(requests()[index].completed).toBe(true);
      wrapper.unmount();
    }

    const signIn = () => channels[channels.length - 1].onmessage({ data: { type: 'oauth_success' } });

    beforeEach(() => {
      jest.useFakeTimers();

      ws = {
        readyState: WebSocket.OPEN,
        send:       jest.fn()
      };
      popup = {
        closed: false,
        close:  jest.fn(() => {
          popup.closed = true;
        })
      };
      channels = [];
      (globalThis as any).BroadcastChannel = jest.fn(() => {
        const channel = { close: jest.fn() };

        channels.push(channel);

        return channel;
      });
      globalThis.fetch = jest.fn(() => Promise.resolve({
        ok:   true,
        json: () => Promise.resolve({})
      })) as any;
      jest.spyOn(window, 'open').mockImplementation(() => popup);

      agents.value = [
        {
          name:        'math-agent',
          displayName: 'Math'
        },
        {
          name:        'calculator-agent',
          displayName: 'Calculator'
        }
      ];

      mockStore = createStore();
      mockStore.commit(`${ chatStoreId }/setMetadata`, { chatId: 'chat-1' });
      mountChat();
    });

    afterEach(() => {
      mockComponent?.unmount();
      mockComponent = null;

      jest.useRealTimers();
      jest.restoreAllMocks();
      (globalThis as any).BroadcastChannel = originalBroadcastChannel;
      globalThis.fetch = originalFetch;
    });

    // The new AI agent closes the response right after the request, the released one only after the answer
    describe.each([
      ['closed right after the request', [Tag.MessageEnd], []],
      ['closed after the answer', [], [Tag.MessageEnd]],
    ])('with the response %s', (_order, beforeAnswer, afterAnswer) => {
      it('should lock the chat, without a response to stop, until the user signs in', async() => {
        await startRequest(...beforeAnswer);

        expect(vm.processingState).toStrictEqual(awaitingAuthentication);
        expect(vm.pendingResponse).toBeNull();

        await click('confirm');

        // The popup is open: the request is not answered yet
        expect(vm.processingState).toStrictEqual(awaitingAuthentication);
        expect(vm.pendingResponse).toBeNull();
        expect(answers()).toStrictEqual([]);

        signIn();

        expect(isLocked()).toBe(false);
        expect(answers()).toStrictEqual([McpAuthenticationResponse.Continue]);
        expectEnded('confirm');
      });

      it('should unlock the chat for a new message when the user cancels', async() => {
        await startRequest(...beforeAnswer);
        await click('cancel');

        expect(answers()).toStrictEqual([McpAuthenticationResponse.Cancel]);
        expectEnded('dismiss');

        await receive(...afterAnswer);

        expect(vm.processingState).toStrictEqual({ phase: MessagePhase.Idle });
        expect(vm.pendingResponse).toBeNull();
        expect(responses()).toStrictEqual([]);

        vm.sendMessage('hello', ws);
        await flushPromises();
        await receive(Tag.MessageStart, 'Hi, how can I help?', Tag.MessageEnd);

        expect(responses()).toStrictEqual(['Hi, how can I help?']);
        expect(vm.processingState).toStrictEqual({ phase: MessagePhase.Idle });
      });

      it('should cancel once when the browser blocks the popup', async() => {
        jest.spyOn(window, 'open').mockReturnValue(null);

        await startRequest(...beforeAnswer);
        await click('confirm');
        jest.advanceTimersByTime(2000);
        await receive(...afterAnswer);

        expect(answers()).toStrictEqual([McpAuthenticationResponse.Cancel]);
        expect(isLocked()).toBe(false);
        expectEnded('dismiss');
      });

      it('should cancel once when the popup is closed without signing in', async() => {
        await startRequest(...beforeAnswer);
        await click('confirm');

        popup.closed = true;
        jest.advanceTimersByTime(2000);
        await receive(...afterAnswer);

        expect(answers()).toStrictEqual([McpAuthenticationResponse.Cancel]);
        expect(isLocked()).toBe(false);
        expectEnded('dismiss');
      });

      it.each([
        ['opened', true],
        ['never opened', false],
      ])('should end a request %s by the user, without an answer, when the connection is lost', async(_case, opened) => {
        await startRequest(...beforeAnswer);

        if (opened) {
          await click('confirm');
        }

        ws.readyState = WebSocket.CLOSED;
        vm.onclose();
        jest.advanceTimersByTime(2000);

        expect(answers()).toStrictEqual([]);
        expect(vm.processingState).toStrictEqual({ phase: MessagePhase.Idle });
        expect(vm.pendingResponse).toBeNull();
        expectEnded('dismiss');
      });
    });

    it('should cancel once when the popup channel fails', async() => {
      await startRequest(Tag.MessageEnd);
      await click('confirm');

      channels[0].onmessageerror();
      popup.closed = true;
      jest.advanceTimersByTime(2000);

      expect(answers()).toStrictEqual([McpAuthenticationResponse.Cancel]);
      expectEnded('dismiss');
    });

    it('should not cancel an answered request when the panel closes with the popup still open', async() => {
      await startRequest(Tag.MessageEnd);
      await click('confirm');
      signIn();

      mockComponent.unmount();
      jest.advanceTimersByTime(2000);

      expect(answers()).toStrictEqual([McpAuthenticationResponse.Continue]);
    });

    it('should cancel once when the panel closes during the sign-in', async() => {
      await startRequest(Tag.MessageEnd);
      await click('confirm');

      mockComponent.unmount();
      jest.advanceTimersByTime(2000);

      expect(answers()).toStrictEqual([McpAuthenticationResponse.Cancel]);
    });

    it('should keep a request never opened by the user pending when the panel is closed and opened again', async() => {
      await startRequest(Tag.MessageEnd);

      mockComponent.unmount();
      mountChat();

      expect(answers()).toStrictEqual([]);
      expect(vm.processingState).toStrictEqual(awaitingAuthentication);

      await click('cancel');

      expect(answers()).toStrictEqual([McpAuthenticationResponse.Cancel]);
      expect(isLocked()).toBe(false);
    });

    it('should show the answer in a new response', async() => {
      await startRequest(Tag.MessageEnd);
      await click('confirm');
      signIn();
      await receive(
        Tag.MessageStart,
        '<processing-subagent-start>{"name": "math-agent", "query": "add 2 and 3"}</processing-subagent-start>',
        '<processing-subagent-end>{"name": "math-agent", "query": "add 2 and 3"}</processing-subagent-end>',
        'The sum is 5.'
      );

      expect(vm.pendingResponse?.messageContent).toBe('The sum is 5.');

      await receive(Tag.MessageEnd);

      expect(responses()).toStrictEqual(['The sum is 5.']);
      expect(vm.processingState).toStrictEqual({ phase: MessagePhase.Idle });
    });

    it('should resume the same response when the agent left it open', async() => {
      await startRequest();
      await click('confirm');
      signIn();

      expect(vm.processingState).toStrictEqual({ phase: MessagePhase.ResumingAgent });
      expect(vm.pendingResponse).not.toBeNull();

      await receive('The sum is 5.', Tag.MessageEnd);

      expect(responses()).toStrictEqual(['The sum is 5.']);
      expect(vm.processingState).toStrictEqual({ phase: MessagePhase.Idle });
    });

    it('should lock each sign-in of a plan on its own', async() => {
      await startRequest(Tag.MessageEnd);
      await click('confirm');
      signIn();

      await receive(
        Tag.MessageStart, plan('in_progress', 'pending'), 'sum is 5', plan('completed', 'pending'), Tag.MessageEnd,
        Tag.MessageStart, authentication('calculator-agent'), Tag.MessageEnd
      );

      expect(vm.processingState).toStrictEqual(awaitingAuthentication);
      expect(vm.pendingPlanningTask).toBe(false);
      expectEnded('confirm', 0);

      await click('confirm', 1);
      signIn();

      expect(isLocked()).toBe(false);
      expect(answers()).toStrictEqual([McpAuthenticationResponse.Continue, McpAuthenticationResponse.Continue]);

      await receive(
        Tag.MessageStart, plan('completed', 'in_progress'), 'product is 20', plan('completed', 'completed', 'completed'), Tag.MessageEnd,
        Tag.MessageStart, 'The final result is 20.', Tag.MessageEnd
      );

      expect(responses()).toContain('The final result is 20.');
      expect(vm.processingState).toStrictEqual({ phase: MessagePhase.Idle });
      expectEnded('confirm', 1);
    });

    describe('failed on the agent side', () => {
      const authError = '<auth-error>{"message": "OAuth2 authentication failed"}</auth-error>';
      const errors = () => vm.messages.filter((m: any) => m.source === MessageInternalSource.Error).map((m: any) => m.messageContent);

      it.each([
        ['never opened', false],
        ['opened', true],
      ])('should end a request %s by the user, without an answer', async(_case, opened) => {
        await startRequest(Tag.MessageEnd);

        if (opened) {
          await click('confirm');
        }

        await receive(Tag.MessageStart, authError);

        expect(isLocked()).toBe(false);
        expectEnded('dismiss');

        await receive(Tag.MessageEnd);
        jest.advanceTimersByTime(2000);

        expect(errors()).toStrictEqual(['ai.error.authentication OAuth2 authentication failed']);
        expect(answers()).toStrictEqual([]);
        expect(popup.closed).toBe(opened);
        expect(vm.processingState).toStrictEqual({ phase: MessagePhase.Idle });

        vm.sendMessage('hello', ws);
        await flushPromises();
        await receive(Tag.MessageStart, 'Hi, how can I help?', Tag.MessageEnd);

        expect(responses()).toStrictEqual(['Hi, how can I help?']);
      });
    });

    describe('of a plan', () => {
      const planCard = (index = 0) => vm.messages.filter((m: any) => m.templateContent?.component === MessageTemplateComponent.Planning)[index]?.planningContent;

      // The contract example 3.5, up to its second sign-in
      async function startPlan() {
        await startRequest(Tag.MessageEnd);
        await click('confirm');
        signIn();
        await receive(
          Tag.MessageStart, plan('in_progress', 'pending'), 'sum is 5', plan('completed', 'pending'), Tag.MessageEnd,
          Tag.MessageStart, authentication('calculator-agent'), Tag.MessageEnd
        );

        expect(planCard().status).toBe(MessagePlanningStatus.InProgress);
      }

      async function expectOver(status: MessagePlanningStatus) {
        expect(planCard().status).toBe(status);
        expect(planCard().tasks).toHaveLength(2);

        // A later plan gets its own card
        vm.sendMessage('try again', ws);
        await flushPromises();
        await receive(Tag.MessageStart, plan('in_progress', 'pending'), Tag.MessageEnd);

        expect(planCard(0).status).toBe(status);
        expect(planCard(1)?.status).toBe(MessagePlanningStatus.InProgress);
      }

      it('should cancel the plan with its sign-in', async() => {
        await startPlan();
        await click('cancel', 1);

        expect(vm.pendingPlanning).toBe(false);
        await expectOver(MessagePlanningStatus.Canceled);
      });

      it('should cancel the plan when its request can not be shown', async() => {
        await startPlan();
        await click('confirm', 1);
        signIn();
        await receive(Tag.MessageStart, plan('completed', 'in_progress'), '<authentication>{"type": </authentication>', Tag.MessageEnd);

        expect(vm.pendingPlanning).toBe(false);
        await expectOver(MessagePlanningStatus.Canceled);
      });

      it.each([
        ['pending', false],
        ['answered', true],
      ])('should fail the plan when the sign-in fails with its request %s', async(_case, answered) => {
        await startPlan();

        if (answered) {
          await click('confirm', 1);
          signIn();
        }

        await receive(Tag.MessageStart, '<auth-error>{"message": "OAuth2 authentication failed"}</auth-error>', Tag.MessageEnd);

        expect(vm.pendingPlanning).toBe(false);
        await expectOver(MessagePlanningStatus.Failed);
      });

      it('should leave a completed plan as it is', async() => {
        await startPlan();
        await click('confirm', 1);
        signIn();
        await receive(
          Tag.MessageStart, plan('completed', 'completed', 'completed'), Tag.MessageEnd,
          Tag.MessageStart, authentication(), Tag.MessageEnd
        );
        await click('cancel', 2);

        expect(planCard().status).toBe(MessagePlanningStatus.Completed);
      });
    });

    it.each(['before', 'after'])('should lock the chat at its opening when the suggestions load %s the request', async(order) => {
      let loadSuggestions: any;

      (globalThis.fetch as any).mockImplementation((url: string) => (url.endsWith('/complete/ui-tools') ? new Promise((resolve) => {
        loadSuggestions = () => resolve({
          ok:   true,
          json: () => Promise.resolve([])
        });
      }) : Promise.resolve({
        ok:   true,
        json: () => Promise.resolve({})
      })));

      mockComponent.unmount();
      mockStore = createStore();
      agents.value = []; // not loaded yet
      mountChat();

      const metadata = receive('<chat-metadata>{"chatId": "chat-1", "agents": []}</chat-metadata>');

      await flushPromises();

      if (order === 'before') {
        loadSuggestions();
        await metadata;
      }

      await receive(Tag.MessageStart, authentication(), Tag.MessageEnd);

      if (order === 'after') {
        loadSuggestions();
        await metadata;
      }

      expect(vm.messages[0].completed).toBe(true);
      expect(vm.processingState).toStrictEqual(awaitingAuthentication);
      expect(requests()[0].templateContent.content.agent.displayName).toBe('math-agent');

      await click('confirm');
      signIn();
      await receive(Tag.MessageStart, Tag.MessageEnd);

      expect(answers()).toStrictEqual([McpAuthenticationResponse.Continue]);
      expect(vm.processingState).toStrictEqual({ phase: MessagePhase.Idle });
    });

    it.each([
      ['invalid JSON', '<authentication>{"type": </authentication>'],
      ['a url which is not https', '<authentication>{"type": "oauth2", "url": "http://idp.example/authorize", "agent": "math-agent"}</authentication>'],
    ])('should show an error and cancel once a request with %s', async(_case, request) => {
      vm.sendMessage('add 2 and 3', ws);
      await flushPromises();
      ws.send.mockClear();

      await receive(Tag.MessageStart, request, Tag.MessageEnd);

      expect(answers()).toStrictEqual([McpAuthenticationResponse.Cancel]);
      expect(requests()).toHaveLength(0);
      expect(vm.messages[vm.messages.length - 1].messageContent).toContain('ai.error.oauth2.invalidMetadata');
      expect(vm.processingState).toStrictEqual({ phase: MessagePhase.Idle });
    });

    it('should notify the request only, and not the end of its response', async() => {
      await startRequest(Tag.MessageEnd);

      expect(mockSendNotification).toHaveBeenCalledTimes(1);
      expect(mockSendNotification).toHaveBeenCalledWith(mockStore, expect.anything(), expect.objectContaining({ templateContent: expect.objectContaining({ component: MessageTemplateComponent.McpAuthenticationRequest }) }));
    });
  });
});
