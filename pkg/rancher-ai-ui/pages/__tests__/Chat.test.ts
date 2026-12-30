import {
  describe, it, expect, beforeEach, afterEach, jest
} from '@jest/globals';
import { ref } from 'vue';
import { flushPromises, shallowMount } from '@vue/test-utils';
import {
  AIServiceState, McpAuthenticationResponse, McpTokenRefreshResponse, MessagePhase, MessageTemplateComponent, Role, Tag
} from '../../types';
import Chat from '../Chat.vue';
import Console from '../../components/panels/Console.vue';
import chatStore from '../../store/chat';
import connectionStore from '../../store/connection';
import inputStore from '../../store/input';

const CHAT_ID = 'default';

const mockDeploymentState = ref<string>('');

let mockStore: any;

jest.mock('vuex', () => ({ useStore: () => mockStore }));
jest.mock('@shell/composables/useI18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));

// The panels are not under test, and some of their Rancher components can't be compiled here
function mockPanel(name: string) {
  return {
    __esModule: true,
    default:    {
      name,
      template: '<div />'
    }
  };
}

jest.mock('@shell/components/AppModal.vue', () => mockPanel('AppModal'));
jest.mock('../../components/panels/Header.vue', () => mockPanel('Header'));
jest.mock('../../components/panels/Messages.vue', () => mockPanel('Messages'));
jest.mock('../../components/panels/Context.vue', () => mockPanel('Context'));
jest.mock('../../components/panels/Console.vue', () => mockPanel('Console'));
jest.mock('../../components/panels/History.vue', () => mockPanel('History'));
jest.mock('../../components/Processing.vue', () => mockPanel('Processing'));
jest.mock('../../components/header/KeyboardShortcuts.vue', () => mockPanel('KeyboardShortcuts'));
jest.mock('../../components/install/InstallAgent.vue', () => mockPanel('InstallAgent'));
jest.mock('../../dialog/DeleteChatCard.vue', () => mockPanel('DeleteChat'));
jest.mock('../../handlers/notification', () => ({
  __esModule: true,
  default:    {
    message: () => ({
      send:  jest.fn(),
      clear: jest.fn()
    }),
    install: () => ({ clear: jest.fn() })
  }
}));
jest.mock('../../composables/useAIServiceComposable', () => ({
  useAIServiceComposable: () => ({
    hasPermissions:         { value: true },
    aiAgentDeploymentState: mockDeploymentState,
    llmConfig:              { value: {} },
    error:                  { value: null },
  })
}));
jest.mock('../../composables/useAgentComposable', () => ({
  useAgentComposable: () => ({
    agents:      { value: [] },
    agentName:   { value: '' },
    selectAgent: jest.fn(),
    fetchAgents: jest.fn(),
  })
}));
jest.mock('../../composables/useAiAgentInstallerComposable', () => ({
  useAiAgentInstallerComposable: () => ({
    state:               { started: false },
    canInstall:          { value: false },
    isAgentAppMissing:   { value: false },
    isInstallStateKnown: { value: true },
    reset:               jest.fn(),
  })
}));
jest.mock('../../composables/useHeaderComposable', () => ({
  useHeaderComposable: () => ({
    resize:  jest.fn(),
    close:   jest.fn(),
    restore: jest.fn(),
  })
}));
jest.mock('../../composables/useLocalStorageComposable', () => ({ useLocalStorageComposable: () => ({ get: jest.fn() }) }));
jest.mock('../../composables/useToolsComposable', () => ({ useToolsComposable: () => ({ toolsSelector: { value: {} } }) }));

describe('Chat with an OAuth2 authentication', () => {
  const authentication = '<authentication>{"type": "oauth2", "url": "https://idp.example/authorize", "agent": "math-agent"}</authentication>';
  const authError = '<auth-error>{"message": "OAuth2 authentication failed"}</auth-error>';
  const singleOauth2Agent = [{
    name:        'math-agent',
    status:      'active',
    description: 'needs_oauth2'
  }];
  const metadata = (agents: any[]) => `<chat-metadata>${ JSON.stringify({
    chatId:      'chat-1',
    agents,
    storageType: 'in-memory'
  }) }</chat-metadata>`;

  const originalWebSocket = globalThis.WebSocket;
  const originalBroadcastChannel = (globalThis as any).BroadcastChannel;
  const originalFetch = globalThis.fetch;

  let sockets: any[];
  let channels: any[];
  let wrapper: any;

  class FakeWebSocket {
    static OPEN = 1;

    // As for a real WebSocket, the store does not wrap it in a proxy
    get [Symbol.toStringTag]() {
      return 'WebSocket';
    }

    readyState = 0;
    send = jest.fn();
    onopen: any;
    onmessage: any;
    onclose: any;

    constructor() {
      sockets.push(this);
    }

    close(code = 1006) {
      this.readyState = 3;
      this.onclose?.({ code });
    }
  }

  const namespaced = ({ specifics, config }: any) => ({
    [config.namespace]: {
      namespaced: true,
      ...specifics
    }
  });

  const socket = () => sockets[sockets.length - 1];
  const input = () => mockStore.getters['rancher-ai-ui/input/text'];
  const messages = () => Object.values(mockStore.getters['rancher-ai-ui/chat/messages'](CHAT_ID)) as any[];
  const phase = () => mockStore.getters['rancher-ai-ui/chat/processingState'](CHAT_ID).phase;
  const request = () => messages().find((m) => m.templateContent?.component === MessageTemplateComponent.McpAuthenticationRequest);

  // The prompts are sent as JSON, the answers to the authentication as plain text
  const sent = () => sockets.flatMap((ws) => ws.send.mock.calls).map(([value]: any[]) => (value.startsWith('{') ? JSON.parse(value).prompt : value));

  const askLiz = (messageContent: string) => mockStore.commit('rancher-ai-ui/chat/addToMessageBox', {
    chatId:  CHAT_ID,
    message: {
      role: Role.User,
      messageContent
    }
  });

  const type = (text: string) => wrapper.findComponent(Console).vm.$emit('input:content', text);

  async function openPanel() {
    mockDeploymentState.value = '';
    wrapper = shallowMount(Chat, { global: { mocks: { t: (key: string) => key } } });
    mockDeploymentState.value = AIServiceState.Active;
    await flushPromises();
  }

  // Opens every socket still connecting, as the browser does
  async function connect() {
    sockets.filter((ws) => ws.readyState === 0).forEach((ws) => {
      ws.readyState = FakeWebSocket.OPEN;
      ws.onopen({ target: ws });
    });
    await flushPromises();
  }

  async function loseConnection() {
    await openPanel();
    await connect();
    await receive(metadata([]));
    socket().close();
    await flushPromises();
  }

  async function receive(...frames: string[]) {
    for (const data of frames) {
      await socket().onmessage({
        data,
        target: socket()
      });
      await flushPromises();
    }
  }

  async function answer(action: 'confirm' | 'cancel') {
    if (action === 'confirm') {
      request().actions[0].action();
      channels[channels.length - 1].onmessage({ data: { type: 'oauth_success' } });
    } else {
      request().actions[1].action();
    }
    await flushPromises();
  }

  beforeEach(() => {
    sockets = [];
    channels = [];

    (globalThis as any).WebSocket = FakeWebSocket;
    (globalThis as any).BroadcastChannel = jest.fn(() => {
      const channel = { close: jest.fn() };

      channels.push(channel);

      return channel;
    });
    globalThis.fetch = jest.fn(() => Promise.resolve({
      ok:   true,
      json: () => Promise.resolve({})
    })) as any;
    jest.spyOn(window, 'open').mockImplementation(() => ({
      closed: false,
      close:  jest.fn()
    }) as any);

    mockStore = jest.requireActual<any>('vuex').createStore({
      getters: {
        'rancher/byId':     () => () => null,
        'management/byId':  () => () => null,
        'auth/principalId': () => 'user',
        'i18n/t':           () => (key: string) => key,
      },
      modules: {
        ...namespaced(chatStore),
        ...namespaced(connectionStore),
        ...namespaced(inputStore),
        'rancher-ai-ui/context': {
          namespaced: true,
          getters:    {
            all:     () => [],
            default: () => [],
            active:  () => [],
          }
        }
      }
    });
  });

  afterEach(() => {
    wrapper.unmount();

    if (socket().readyState === FakeWebSocket.OPEN) {
      socket().close();
    }

    jest.restoreAllMocks();
    (globalThis as any).WebSocket = originalWebSocket;
    (globalThis as any).BroadcastChannel = originalBroadcastChannel;
    globalThis.fetch = originalFetch;
  });

  describe('a message from a Rancher page while the request is pending', () => {
    beforeEach(async() => {
      await openPanel();
      await connect();
      await receive(metadata([]));
      type('add 2 and 3');
      await flushPromises();
      await receive(Tag.MessageStart, authentication, Tag.MessageEnd);

      askLiz('hello');
      await flushPromises();
    });

    it('should be put in the console input after the sign-in', async() => {
      expect(sent()).toStrictEqual(['add 2 and 3']);

      await answer('confirm');

      expect(phase()).toBe(MessagePhase.ResumingAgent);

      await receive(Tag.MessageStart, 'The sum is 5.', Tag.MessageEnd);

      expect(sent()).toStrictEqual(['add 2 and 3', McpAuthenticationResponse.Continue]);
      expect(input()).toBe('hello');
      expect(phase()).toBe(MessagePhase.Idle);
    });

    it('should be sent once after a cancel', async() => {
      await answer('cancel');
      await receive(Tag.MessageStart, 'Hi, how can I help?', Tag.MessageEnd);

      expect(sent()).toStrictEqual(['add 2 and 3', McpAuthenticationResponse.Cancel, 'hello']);
      expect(input()).toBe('');
    });

    it('should be put in the console input when the sign-in fails', async() => {
      await receive(Tag.MessageStart, authError, Tag.MessageEnd);

      expect(sent()).toStrictEqual(['add 2 and 3']);
      expect(input()).toBe('hello');
    });
  });

  it('should not send a message from a Rancher page between the sign-in and the resumed response', async() => {
    await openPanel();
    await connect();
    await receive(metadata([]));
    type('add 2 and 3');
    await flushPromises();
    await receive(Tag.MessageStart, authentication, Tag.MessageEnd);
    await answer('confirm');

    askLiz('hello');
    await flushPromises();

    expect(sent()).toStrictEqual(['add 2 and 3', McpAuthenticationResponse.Continue]);
    expect(input()).toBe('hello');
  });

  describe.each([
    ['a message from a Rancher page with the chat closed', async() => {
      askLiz('hello');
      await openPanel();
      await connect();
    }],
    ['a message typed after the connection was lost', async() => {
      await loseConnection();
      type('hello');
      await flushPromises();
      await connect();
    }],
    ['a message from a Rancher page after the connection was lost', async() => {
      await loseConnection();
      askLiz('hello');
      await flushPromises();
      await connect();
    }],
    ['a message from a Rancher page after the connection was lost, with the chat closed', async() => {
      await loseConnection();
      wrapper.unmount();
      askLiz('hello');
      await openPanel();
      await connect();
    }],
  ])('%s', (_case, waitForConnection) => {
    beforeEach(waitForConnection);

    it('should be sent once after the sign-in of the chat opening', async() => {
      await receive(metadata(singleOauth2Agent), Tag.MessageStart, authentication, Tag.MessageEnd);
      expect(sent()).toStrictEqual([]);

      await answer('confirm');
      await receive(Tag.MessageStart);
      expect(sent()).toStrictEqual([McpAuthenticationResponse.Continue]);

      await receive(Tag.MessageEnd);
      await receive(Tag.MessageStart, 'Hi, how can I help?', Tag.MessageEnd);

      expect(sent()).toStrictEqual([McpAuthenticationResponse.Continue, 'hello']);
      expect(input()).toBe('');
      expect(messages().filter((m) => m.role === Role.User).map((m) => m.messageContent)).toStrictEqual(['hello']);
    });

    it('should be sent once right after a cancel', async() => {
      await receive(metadata(singleOauth2Agent), Tag.MessageStart, authentication, Tag.MessageEnd);
      await answer('cancel');

      expect(sent()).toStrictEqual([McpAuthenticationResponse.Cancel, 'hello']);

      await receive(Tag.MessageStart, 'Hi, how can I help?', Tag.MessageEnd);

      expect(sent()).toStrictEqual([McpAuthenticationResponse.Cancel, 'hello']);
    });

    it('should be sent once after a failed sign-in', async() => {
      await receive(metadata(singleOauth2Agent), Tag.MessageStart, authError);
      expect(sent()).toStrictEqual([]);

      await receive(Tag.MessageEnd);
      expect(sent()).toStrictEqual(['hello']);
    });

    it('should be sent once after a silent refresh', async() => {
      await receive(metadata(singleOauth2Agent), Tag.MessageStart, '<token-refresh>{"agent": "math-agent"}</token-refresh>');
      expect(sent()).toStrictEqual([McpTokenRefreshResponse.Confirm]);

      await receive(Tag.MessageEnd);
      expect(sent()).toStrictEqual([McpTokenRefreshResponse.Confirm, 'hello']);
    });

    it('should wait for the sign-in when the other agents are in error', async() => {
      await receive(metadata([...singleOauth2Agent, {
        name:   'broken-agent',
        status: 'error'
      }]));

      expect(sent()).toStrictEqual([]);
    });

    it.each([
      ['another agent is active', [...singleOauth2Agent, {
        name:   'rancher',
        status: 'active'
      }]],
      ['the single agent needs no sign-in', [{
        name:   'rancher',
        status: 'active'
      }]],
      ['the agent which needs the sign-in is not active', [{
        ...singleOauth2Agent[0],
        status: 'error'
      }]],
    ])('should be sent at once when %s', async(_agents, agents) => {
      await receive(metadata(agents));

      expect(sent()).toStrictEqual(['hello']);
      expect(input()).toBe('');
    });

    it('should be put in the console input when the connection is lost before it is sent', async() => {
      await receive(metadata(singleOauth2Agent), Tag.MessageStart, authentication, Tag.MessageEnd);
      socket().close();
      await flushPromises();

      expect(sent()).toStrictEqual([]);
      expect(input()).toBe('hello');
    });

    it('should not be replaced by a message from a Rancher page', async() => {
      await receive(metadata(singleOauth2Agent), Tag.MessageStart, authentication, Tag.MessageEnd);
      askLiz('bye');
      await flushPromises();
      await answer('confirm');
      await receive(Tag.MessageStart, Tag.MessageEnd);

      expect(sent()).toStrictEqual([McpAuthenticationResponse.Continue, 'hello']);
      expect(input()).toBe('bye');
    });
  });

  it('should put a message from a Rancher page in the console input when the chat can not connect again', async() => {
    await loseConnection();
    askLiz('hello');
    await flushPromises();
    socket().close();
    await flushPromises();

    expect(sent()).toStrictEqual([]);
    expect(input()).toBe('hello');
  });

  it('should open one connection for a message from a Rancher page with the chat closed', async() => {
    await loseConnection();
    wrapper.unmount();
    askLiz('hello');
    await openPanel();
    await connect();

    expect(sockets.filter((ws) => ws.readyState === FakeWebSocket.OPEN)).toStrictEqual([socket()]);
  });
});
