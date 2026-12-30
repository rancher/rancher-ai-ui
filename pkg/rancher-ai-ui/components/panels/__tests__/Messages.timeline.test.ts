import fs from 'fs';
import { computed, defineComponent, h } from 'vue';
import { createStore, Store } from 'vuex';
import { DOMWrapper, flushPromises, mount, VueWrapper } from '@vue/test-utils';
import Messages from '../Messages.vue';
import chatStore from '../../../store/chat';
import { useChatMessageComposable } from '../../../composables/useChatMessageComposable';
import { Agent, ConfirmationStatus, Message } from '../../../types';
import { formatFileMessages } from '../../../utils/format';
import { extractMessageText } from '../../../utils/label';

const mockTexts = jest.requireActual<any>('js-yaml').load(fs.readFileSync('pkg/rancher-ai-ui/l10n/en-us.yaml', 'utf8'));

jest.mock('@shell/composables/useI18n', () => ({ useI18n: () => ({ t: (key: string) => key.split('.').reduce((acc, k) => acc?.[k], mockTexts) ?? key }) }));
jest.mock('@components/RcButton/RcButton.vue', () => ({
  __esModule: true,
  default:    { template: '<button><slot /></button>' }
}));
jest.mock('../../../handlers/notification', () => ({
  __esModule: true,
  default:    { message: () => ({ send: jest.fn() }) }
}));
jest.mock('../../../handlers/authentication', () => ({
  __esModule: true,
  default:    {
    createOauth2AuthenticationRequest: (_: any, onConfirm: () => void) => onConfirm(),
    abortPendingRequests:              jest.fn()
  }
}));
jest.mock('../../../composables/useLocalStorageComposable', () => ({ useLocalStorageComposable: () => ({ get: () => true }) }));
jest.mock('../../../composables/useInputComposable', () => ({ useInputComposable: () => ({}) }));
jest.mock('../../../composables/useAIAgentApiComposable', () => ({
  useAIAgentApiComposable: () => ({
    fetchChatUsage:                jest.fn(),
    refreshMcpAuthenticationToken: jest.fn()
  })
}));
jest.mock('../../../composables/useToolsComposable', () => ({ useToolsComposable: () => ({ toolsSelector: { value: {} } }) }));
jest.mock('../../../composables/useContextComposable', () => ({ useContextComposable: () => ({ selectedContext: { value: [] } }) }));
jest.mock('../../message/template/Welcome.vue', () => ({
  __esModule: true,
  default:    { template: '<div />' }
}));
jest.mock('../../message/avatar/UserAvatar.vue', () => ({
  __esModule: true,
  default:    { template: '<div />' }
}));
jest.mock('../../tools/index.vue', () => ({
  __esModule: true,
  default:    {
    props:    ['message'],
    template: '<div><i v-for="tool in message.tools" class="ui-tool" /></div>'
  }
}));
jest.mock('../../tools/Tool.vue', () => ({
  __esModule: true,
  default:    {
    props:    ['message', 'name'],
    template: '<div><i v-if="message.tools?.some((t) => t.toolName === name)" class="options" /></div>'
  }
}));
jest.mock('../../message/resource-buttons/index.vue', () => ({
  __esModule: true,
  default:    { template: '<i class="resources" />' }
}));

const agents = [
  {
    name:        'rancher',
    displayName: 'Rancher'
  },
  {
    name:        'fleet',
    displayName: 'Fleet'
  }
] as Agent[];

const RETRY = 'Retry executing the failed subtask';
const RESTART = 'Restart the execution of the entire plan';
const DETAILS = 'Request more details about the failure';

const STATUS: Record<string, string> = {
  run:       'in_progress',
  wait:      'pending',
  done:      'completed',
  failed:    'failed',
  cancelled: 'cancelled',
};

const eventId = (n: string) => `cda6daea-5e0c-467f-827f-163b2be2376${ n }`;

/**
 * Expands the shorthand of the contract, section 7. withId: false gives the frames of a released AI agent.
 */
function createExpander({ withId = true } = {}) {
  const started: Record<string, object> = {};

  const event = (n: string, [type, name, detail]: string[]) => ({
    ...(withId ? { id: eventId(n) } : {}),
    type,
    name:      name || '',
    ...(type === 'agent' && detail ? { query: detail } : {}),
    ...(type === 'tool' ? { tool: detail } : {}),
    startedAt: `2026-12-30T10:24:0${ n }.842Z`
  });

  const plan = (args: string[]) => {
    const [first, second, status] = args.map((s) => STATUS[s]);
    const options = first === 'failed' ? [RETRY, RESTART, DETAILS] : [RETRY, RESTART];

    return {
      tasks: [
        {
          task:           'T1',
          additionalInfo: 'details',
          status:         first,
          agent:          'rancher',
          ...(args.includes('+retry') ? {
            actions: options,
            tools:   [{
              toolName: 'select-option',
              input:    Object.fromEntries(options.map((option, i) => [`option${ i + 1 }`, option]))
            }]
          } : {})
        },
        {
          task:           'T2',
          additionalInfo: 'details',
          status:         second,
          agent:          'fleet'
        }
      ],
      approval:      args.includes('+approval'),
      status,
      awaitingInput: args.includes('+input')
    };
  };

  return (short: string): string => {
    const [name, ...args] = short.split(' ');
    const [, kind, n] = name.match(/^([SE])(\d)$/) || [];

    if (kind === 'S') {
      started[n] = event(n, args);

      return `<processing-subagent-start>${ JSON.stringify(started[n]) }</processing-subagent-start>`;
    }
    if (kind === 'E') {
      return `<processing-subagent-end>${ JSON.stringify({
        ...started[n],
        durationMs: Number(args[0]),
        ...(args[1] ? { tokens: Number(args[1]) } : {})
      }) }</processing-subagent-end>`;
    }

    switch (name) {
    case 'P': return `<plan>${ JSON.stringify(plan(args)) }</plan>`;
    case 'MCP': return '<mcp-response>[{"kind": "Pod", "name": "nginx"}]</mcp-response>';
    case 'UIT': return '<ui-tools>[{"toolName": "show-yaml", "input": {}}]</ui-tools>';
    case 'CONF': return '<confirmation-response>{"type": "external", "name": "scale", "args": {"replicas": 2}}</confirmation-response>';
    case 'AUTH': return `<authentication>{"type": "oauth2", "url": "https://idp.example/authorize", "agent": "${ args[0] }"}</authentication>`;
    case 'ERR': return '<error>{"message": "boom"}</error>';
    case 'STOP': return `<stop-message>{"reason": "${ args[0] }"}</stop-message>`;
    default: return short.replace(/^"([\s\S]*)"$/, '$1');
    }
  };
}

const ROW = '.chat-event, .planning-state-container, .chat-message, .chat-system-message, .chat-system-mcp-request-request-msg-bubble';

describe('Messages.vue - order of arrival', () => {
  let store: Store<any>;
  let wrapper: VueWrapper<any>;
  let chat: ReturnType<typeof useChatMessageComposable>;
  let ws: WebSocket;
  let fetchMessages: (chatId: string) => Promise<Message[]>; // eslint-disable-line no-unused-vars

  const mountChat = () => {
    wrapper = mount(defineComponent({
      setup() {
        fetchMessages = jest.requireActual<any>('../../../composables/useAIAgentApiComposable').useAIAgentApiComposable(computed(() => agents)).fetchMessages;
        chat = useChatMessageComposable('chat-1', computed(() => true), computed(() => agents), computed(() => ''), jest.fn());

        return () => h(Messages, {
          activeChatId:        'c1',
          messages:            chat.messages.value,
          processingState:     chat.processingState.value,
          pendingResponse:     chat.pendingResponse.value,
          agents,
          'onUpdate:message':  chat.updateMessage,
          'onConfirm:message': (args: any) => chat.confirmMessage(args, ws),
        } as any);
      }
    }), {
      global: {
        plugins:    [store],
        mocks:      { t: (key: string) => key },
        directives: {
          'clean-html': (el: HTMLElement, { value }: any) => {
            el.innerHTML = value;
          },
          'clean-tooltip': {}
        }
      }
    });
  };

  const pendingAuth = () => [...chat.messages.value].reverse().find((m: Message) => m.actions?.length && !m.confirmation);

  const send = async(input: string) => {
    const lastConfirmation = [...chat.messages.value].reverse().find((m: Message) => m.confirmation?.status === ConfirmationStatus.Pending);

    switch (input) {
    case 'yes':
    case 'no': return chat.confirmMessage({
      message: lastConfirmation,
      result:  input === 'yes'
    }, ws);
    case 'stop': return chat.stopMessage(ws);
    case 'confirmed':
    case 'canceled': return (pendingAuth()?.actions?.[input === 'confirmed' ? 0 : 1] as any).action();
    default: return chat.sendMessage(input.replace(' +tools', ''), ws);
    }
  };

  const play = async(traffic: string, expand = createExpander()) => {
    for (const short of traffic.split(' ; ')) {
      if (short.startsWith('U> ')) {
        await send(short.slice(3));
      } else {
        await chat.onmessage({
          data:   expand(short),
          target: ws
        } as any);
      }
    }
    await flushPromises();
  };

  const describeRow = (row: DOMWrapper<Element>) => {
    if (row.classes('chat-event')) {
      if (row.find('.icon-thinking-process').exists()) {
        return 'thinking';
      }

      return `S${ row.attributes('data-testid')?.slice(-1) }`;
    }
    if (row.classes('planning-state-container')) {
      return 'plan';
    }
    if (row.classes('chat-system-message')) {
      return 'system';
    }
    if (row.classes('chat-system-mcp-request-request-msg-bubble')) {
      return 'sign-in';
    }
    if (row.find('.chat-msg-bubble-error').exists()) {
      return 'error';
    }
    if (row.find('.confirmation-action').exists()) {
      return 'confirmation';
    }
    const text = row.find('[data-testid="rancher-ai-ui-chat-message-formatted-content"]');

    return `${ row.classes('chat-message-user') ? 'user: ' : '' }${ text.exists() ? text.text() : 'no text' }`;
  };

  const rows = () => wrapper.findAll(ROW).map(describeRow);
  const event = (n: number) => wrapper.find(`[data-testid="rancher-ai-ui-chat-event-${ eventId(String(n)) }"]`);
  const part = (n: number, name: string) => event(n).find(`[data-testid="rancher-ai-ui-chat-event-${ name }"]`);
  const running = () => wrapper.findAll('[data-testid="rancher-ai-ui-chat-event-running"]');
  const answer = (text: string) => wrapper.findAll('.chat-message').find((m) => m.text().includes(text)) as DOMWrapper<Element>;

  const setup = () => {
    ws = { send: jest.fn() } as any;
    store = createStore({
      modules: {
        'rancher-ai-ui/chat': {
          namespaced: true,
          ...chatStore.specifics as any
        }
      },
      getters: {
        'rancher/byId':     () => () => ({}),
        'auth/principalId': () => '',
        'i18n/t':           () => (key: string) => key,
      }
    });
    store.commit('rancher-ai-ui/chat/setMetadata', { chatId: 'c1' });
    mountChat();
  };

  beforeEach(setup);

  afterEach(() => wrapper.unmount());

  it.each([
    ['7.1 one agent', 'U> Q +tools ; <message> ; S1 agent rancher ; S2 tool rancher listPods ; E2 28 ; MCP ; "There is one pod." ; S3 ui-tools ; <processing-ui-tools/> ; UIT ; E3 1 320 ; E1 52 220 ; </message>',
      ['user: Q', 'S1', 'S2', 'There is one pod.', 'S3']],
    ['7.2 supervisor', 'U> Q +tools ; <message> ; S1 agent rancher Q ; S2 tool rancher listPods ; E2 4 ; MCP ; E1 16 220 ; "Final answer." ; S3 ui-tools ; <processing-ui-tools/> ; UIT ; E3 2 320 ; </message>',
      ['user: Q', 'S1', 'S2', 'Final answer.', 'S3']],
    ['7.3 plan with one task', 'U> Q +tools ; <message> ; S1 agent rancher Q ; S2 tool rancher listPods ; E2 3 ; MCP ; "There is one pod." ; E1 14 220 ; S3 ui-tools ; <processing-ui-tools/> ; UIT ; E3 1 320 ; </message>',
      ['user: Q', 'S1', 'S2', 'There is one pod.', 'S3']],
    ['7.4 plan with two tasks', 'U> Q ; <message> ; P run wait run ; S1 agent rancher T1 ; "Result 1." ; E1 6 110 ; P done wait run ; </message> ; <message> ; P done run run ; S2 agent fleet T2 ; "Result 2." ; E2 6 110 ; P done done done ; </message> ; <message> ; "Final answer." ; </message>',
      ['user: Q', 'plan', 'S1', 'Result 1.', 'S2', 'Result 2.', 'Final answer.']],
    ['7.5 confirmation, one agent, accepted', 'U> Q ; <message> ; S1 agent rancher ; CONF ; E1 8 110 ; </message> ; U> yes ; <message> ; S2 agent rancher ; S3 tool rancher scale ; E3 3 ; "Scaled." ; E2 12 110 ; </message>',
      ['user: Q', 'S1', 'confirmation', 'S2', 'S3', 'Scaled.']],
    ['7.5 confirmation, one agent, refused', 'U> Q ; <message> ; S1 agent rancher ; CONF ; E1 8 110 ; </message> ; U> no ; <message> ; S2 agent rancher ; E2 3 ; </message>',
      ['user: Q', 'S1', 'confirmation', 'S2']],
    ['7.6 confirmation, supervisor, accepted', 'U> Q ; <message> ; S1 agent rancher Q ; E1 5 110 ; CONF ; </message> ; U> yes ; <message> ; S2 agent rancher Q ; S3 tool rancher scale ; E3 3 ; "Scaled." ; E2 10 110 ; "Final answer." ; </message>',
      ['user: Q', 'S1', 'confirmation', 'S2', 'S3', 'Scaled.Final answer.']],
    ['7.6 confirmation, supervisor, refused', 'U> Q ; <message> ; S1 agent rancher Q ; E1 5 110 ; CONF ; </message> ; U> no ; <message> ; S2 agent rancher Q ; E2 3 ; </message>',
      ['user: Q', 'S1', 'confirmation', 'S2']],
    ['7.7 confirmation in a plan, accepted', 'U> Q ; <message> ; P run wait run ; S1 agent rancher T1 ; E1 8 110 ; CONF ; </message> ; U> yes ; <message> ; S2 agent rancher T1 ; S3 tool rancher scale ; E3 26 ; "Scaled." ; E2 35 110 ; P done wait run ; </message> ; <message> ; P done run run ; S4 agent fleet T2 ; "Result 2." ; E4 5 110 ; P done done done ; </message> ; <message> ; "Final answer." ; </message>',
      ['user: Q', 'plan', 'S1', 'confirmation', 'S2', 'S3', 'Scaled.', 'S4', 'Result 2.', 'Final answer.']],
    ['7.7 confirmation in a plan, refused: the retry options are below', 'U> Q ; <message> ; P run wait run ; S1 agent rancher T1 ; E1 5 110 ; CONF ; </message> ; U> no ; <message> ; S2 agent rancher T1 ; E2 4 ; P cancelled wait cancelled +retry ; </message>',
      ['user: Q', 'plan', 'S1', 'confirmation', 'S2', 'no text']],
    ['7.8 plan approval, accepted', 'U> Q ; <message> ; P wait wait wait +approval ; </message> ; U> yes ; <message> ; P run wait run ; S1 agent rancher T1 ; "Result 1." ; E1 5 110 ; P done wait run ; </message> ; <message> ; P done run run ; S2 agent fleet T2 ; "Result 2." ; E2 5 110 ; P done done done ; </message> ; <message> ; "Final answer." ; </message>',
      ['user: Q', 'plan', 'S1', 'Result 1.', 'S2', 'Result 2.', 'Final answer.']],
    ['7.8 plan approval, refused', 'U> Q ; <message> ; P wait wait wait +approval ; </message> ; U> no ; <message> ; P wait wait cancelled ; </message>',
      ['user: Q', 'plan']],
    ['7.9 plan that asks the user', 'U> Q ; <message> ; P run wait run ; S1 agent rancher T1 ; "Which cluster?" ; E1 7 110 ; P run wait run +input ; </message> ; U> local ; <message> ; S2 agent rancher T1 ; "Result 1." ; E2 4 110 ; P done wait run ; </message> ; <message> ; P done run run ; S3 agent fleet T2 ; "Result 2." ; E3 5 110 ; P done done done ; </message> ; <message> ; "Final answer." ; </message>',
      ['user: Q', 'plan', 'S1', 'Which cluster?', 'user: local', 'S2', 'Result 1.', 'S3', 'Result 2.', 'Final answer.']],
    ['7.10 sign-in, supervisor, confirmed', 'U> Q ; <message> ; S1 agent rancher Q1 ; S2 tool rancher listPods ; E2 4 ; MCP ; E1 15 220 ; AUTH fleet ; U> confirmed ; S3 agent fleet Q2 ; E3 5 110 ; "Final answer." ; </message>',
      ['user: Q', 'S1', 'S2', 'sign-in', 'S3', 'Final answer.']],
    ['7.10 with the messages of AI agent #646', 'U> Q ; <message> ; S1 agent rancher Q1 ; S2 tool rancher listPods ; E2 4 ; MCP ; E1 15 220 ; AUTH fleet ; </message> ; U> confirmed ; <message> ; S3 agent fleet Q2 ; E3 5 110 ; "Final answer." ; </message>',
      ['user: Q', 'S1', 'S2', 'sign-in', 'S3', 'Final answer.']],
    ['7.10 sign-in, supervisor, cancelled', 'U> Q ; <message> ; S1 agent rancher Q1 ; S2 tool rancher listPods ; E2 4 ; MCP ; E1 15 220 ; AUTH fleet ; U> canceled ; </message>',
      ['user: Q', 'S1', 'S2', 'sign-in']],
    ['7.11 sign-in for the second task, confirmed', 'U> Q ; <message> ; P run wait run ; S1 agent rancher T1 ; "Result 1." ; E1 6 110 ; P done wait run ; </message> ; <message> ; AUTH fleet ; U> confirmed ; P done run run ; S2 agent fleet T2 ; "Result 2." ; E2 5 110 ; P done done done ; </message> ; <message> ; "Final answer." ; </message>',
      ['user: Q', 'plan', 'S1', 'Result 1.', 'sign-in', 'S2', 'Result 2.', 'Final answer.']],
    ['7.11 sign-in for the second task, cancelled', 'U> Q ; <message> ; P run wait run ; S1 agent rancher T1 ; "Result 1." ; E1 7 110 ; P done wait run ; </message> ; <message> ; AUTH fleet ; U> canceled ; </message>',
      ['user: Q', 'plan', 'S1', 'Result 1.', 'sign-in']],
    ['7.12 sign-in with agents in parallel', 'U> Q ; <message> ; S1 agent rancher Q1 ; AUTH fleet ; U> confirmed ; S2 agent rancher Q1 ; S3 agent fleet Q2 ; E2 9 110 ; E3 10 110 ; "Final answer." ; </message>',
      ['user: Q', 'S1', 'sign-in', 'S2', 'S3', 'Final answer.']],
    ['7.13 sign-in first, plan', 'U> Q ; <message> ; AUTH rancher ; U> confirmed ; P run wait run ; S1 agent rancher T1 ; "Result 1." ; E1 7 ; P done wait run ; </message> ; <message> ; AUTH fleet ; U> confirmed ; P done run run ; S2 agent fleet T2 ; "Result 2." ; E2 5 ; P done done done ; </message> ; <message> ; "Final answer." ; </message>',
      ['user: Q', 'sign-in', 'plan', 'S1', 'Result 1.', 'sign-in', 'S2', 'Result 2.', 'Final answer.']],
    ['7.13 sign-in first, picked agent', 'U> Q ; <message> ; AUTH fleet ; U> confirmed ; </message> ; <message> ; S1 agent fleet ; "Hello." ; E1 12 110 ; </message>',
      ['user: Q', 'sign-in', 'S1', 'Hello.']],
    ['7.14 error, one agent', 'U> Q ; <message> ; S1 agent rancher ; ERR ; </message>',
      ['user: Q', 'S1', 'error']],
    ['7.14 error, supervisor', 'U> Q ; <message> ; S1 agent rancher Q ; E1 3 ; "Final answer." ; </message>',
      ['user: Q', 'S1', 'Final answer.']],
    ['7.14 error, plan with one task', 'U> Q ; <message> ; S1 agent rancher Q ; E1 3 ; ERR ; </message>',
      ['user: Q', 'S1', 'error']],
    ['7.14 error, plan with two tasks: the retry options are below', 'U> Q ; <message> ; P run wait run ; S1 agent rancher T1 ; E1 4 ; P failed wait failed +retry ; </message>',
      ['user: Q', 'plan', 'S1', 'no text']],
    ['7.15 stop, one agent', 'U> Q ; <message> ; S1 agent rancher ; S2 tool rancher slow ; U> stop ; STOP message-manual-stop ; </message>',
      ['user: Q', 'S1', 'S2', 'system']],
    ['7.15 stop, plan', 'U> Q ; <message> ; P run wait run ; S1 agent rancher T1 ; S2 tool rancher slow ; U> stop ; P wait wait cancelled ; STOP planning-manual-stop ; </message>',
      ['user: Q', 'plan', 'S1', 'S2', 'system']],
    ['7.16 new request', 'U> Q ; <message> ; S1 agent rancher ; S2 tool rancher slow ; U> Q2 ; STOP new-request ; </message> ; <message> ; S3 agent rancher ; "Hello." ; E3 6 110 ; </message>',
      ['user: Q', 'S1', 'S2', 'user: Q2', 'S3', 'Hello.']],
    ['7.17 agents in parallel', 'U> Q ; <message> ; S1 agent rancher Q1 ; S2 agent fleet Q2 ; E2 9 110 ; E1 11 110 ; "Final answer." ; </message>',
      ['user: Q', 'S1', 'S2', 'Final answer.']],
    ['7.18 silent refresh', 'U> Q ; <message> ; "A" ; <token-refresh>{"agent": "fleet"}</token-refresh> ; "B" ; </message>',
      ['user: Q', 'AB']],
    ['7.18 failed sign-in', 'U> Q ; <message> ; AUTH fleet ; U> confirmed ; <auth-error>{"message": "…"}</auth-error> ; </message>',
      ['user: Q', 'sign-in', 'error']],
    ['text on both sides of events, in small frames', 'U> Q ; <message> ; "\n" ; "One" ; " " ; S1 agent rancher ; "\n" ; S2 tool rancher listPods ; " " ; "Two" ; E2 4 ; " three" ; S3 ui-tools ; "\n" ; UIT ; "\n" ; E3 1 ; "Four" ; </message>',
      ['user: Q', 'One', 'S1', 'S2', 'Two three', 'S3', 'Four']],
  ])('should show the rows of %s', async(_, traffic, expected) => {
    await play(traffic);

    expect(rows()).toStrictEqual(expected);
    expect(running()).toHaveLength(0);

    // The same without the events, with the frames of a released AI agent
    wrapper.unmount();
    setup();
    await play(traffic, createExpander({ withId: false }));

    const texts = rows();

    expect(texts.filter((row) => /^S\d$/.test(row))).toHaveLength(0);
    expect(wrapper.text()).not.toContain('processing-subagent');
    expect(texts.join('').replace(/\s/g, '')).toBe(expected.filter((row) => !/^S\d$/.test(row)).join('').replace(/\s/g, ''));
  });

  it('should show the resources, UI tools and links of an answer once, with its last text', async() => {
    const extras = () => ({
      tools:     wrapper.findAll('.ui-tool').length,
      resources: wrapper.findAll('.resources').length,
      links:     wrapper.findAll('.chat-msg-source-tag').length
    });

    const resource = '<mcp-response>[{"namespace": "default", "kind": "Pod", "cluster": "local", "name": "nginx", "type": "pod"}]</mcp-response>';

    await play(`U> Q +tools ; <message> ; S1 agent rancher ; ${ resource } ; <mcp-doclink>https://www.rancher.com/why-rancher</mcp-doclink> ; "First." ; AUTH fleet ; U> confirmed ; "Last." ; S3 ui-tools ; UIT ; E3 1 320 ; </message>`);

    expect(rows()).toStrictEqual(['user: Q', 'S1', 'First.', 'sign-in', 'Last.', 'S3']);
    expect(extras()).toStrictEqual({
      tools:     1,
      resources: 1,
      links:     1
    });
    expect(answer('Last.').find('.ui-tool').exists()).toBe(true);
    expect(answer('Last.').find('.resources').exists()).toBe(true);
    expect(answer('Last.').find('.chat-msg-source-tag').exists()).toBe(true);
  });

  it('should show the retry options of a failed plan', async() => {
    await play('U> Q ; <message> ; P run wait run ; S1 agent rancher T1 ; E1 4 ; P failed wait failed +retry ; </message>');

    expect(wrapper.findAll('.options')).toHaveLength(1);
  });

  it('should keep a row open when others are added, when its event ends and when the plan is updated', async() => {
    const expand = createExpander();

    await play('U> Q ; <message> ; P run wait run ; S1 agent rancher T1', expand);
    await part(1, 'toggle').trigger('click');

    const element = event(1).element;

    for (const frame of ['S2 tool rancher listPods', 'E2 3', '"Result 1."', 'E1 6 110', 'P done wait run', '</message>', '<message>', 'S3 agent fleet T2']) {
      await play(frame, expand);

      expect(part(1, 'details').exists()).toBe(true);
    }
    expect(event(1).element).toBe(element);
    expect(part(1, 'tokens').text()).toBe('110');
  });

  it('should keep the console locked and the request pending while a sign-in is open', async() => {
    const expand = createExpander();

    await play('U> Q ; <message> ; S1 agent rancher Q1 ; S2 agent fleet Q2 ; AUTH fleet', expand);

    expect(running()).toHaveLength(0);
    expect(part(1, 'duration').exists()).toBe(false);
    expect(chat.processingState.value).toStrictEqual({ phase: 'awaitingConfirmation' });

    // An end that comes late is applied and does not unlock the console
    await play('E1 9 110', expand);

    expect(part(1, 'duration').text()).toBe('9ms');
    expect(chat.processingState.value).toStrictEqual({ phase: 'awaitingConfirmation' });

    await play('U> confirmed ; S3 agent fleet Q2', expand);

    expect(chat.pendingResponse.value).toBeTruthy();
    expect(running()).toHaveLength(1);

    await play('</message>', expand);

    expect(chat.pendingResponse.value).toBeFalsy();
  });

  it('should apply an end that comes after the message', async() => {
    const expand = createExpander();

    await play('<message> ; S1 agent rancher ; </message> ; <message> ; "Hello."', expand);
    expect(part(1, 'duration').exists()).toBe(false);

    await play('E1 9 110', expand);
    expect(part(1, 'duration').text()).toBe('9ms');
  });

  it('should not show an event as running after the socket closed, and keep it above the next answer', async() => {
    const expand = createExpander();

    await play('U> Q ; <message> ; S1 agent rancher', expand);
    chat.onclose();
    await flushPromises();

    expect(running()).toHaveLength(0);
    expect(part(1, 'duration').exists()).toBe(false);

    await play('U> Q2 ; <message> ; "Hello." ; </message>', expand);

    expect(rows()).toStrictEqual(['user: Q', 'S1', 'user: Q2', 'Hello.']);
  });

  it('should keep a changed preference where it was changed', async() => {
    const expand = createExpander();

    await play('U> Q ; <message> ; "First." ; S1 agent rancher', expand);
    await chat.notifyPreferencesUpdate({
      key:   'planning',
      value: true
    });
    await play('E1 9 ; "Last." ; </message>', expand);

    expect(rows()).toStrictEqual(['user: Q', 'First.', 'S1', 'system', 'Last.']);
  });

  it('should keep the places when the UI tools are taken out of the text', async() => {
    await play('U> Q ; <message> ; "\n\nOne " ; S1 agent rancher ; E1 3 ; "Two" ; S2 ui-tools ; UIT ; "Three" ; </message>');

    expect(rows()).toStrictEqual(['user: Q', 'One', 'S1', 'Two', 'S2', 'Three']);
  });

  it('should keep the order of more than nine messages with the same time', async() => {
    jest.useFakeTimers({
      now:         0,
      doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'queueMicrotask', 'requestAnimationFrame']
    } as any);

    try {
      await play(Array.from({ length: 6 }, (_, i) => `U> Q${ i } ; <message> ; "A${ i }" ; </message>`).join(' ; '));
    } finally {
      jest.useRealTimers();
    }

    expect(rows()).toStrictEqual(Array.from({ length: 6 }, (_, i) => [`user: Q${ i }`, `A${ i }`]).flat());
  });

  it('should have no events in the download', async() => {
    await play('U> Q ; <message> ; S1 agent rancher Q ; S2 tool rancher listPods ; E2 4 ; E1 16 220 ; "Final answer." ; </message>');

    const file = formatFileMessages({} as any, chat.messages.value);

    expect(file).toContain('Final answer.');
    expect(file).not.toContain('listPods');
    expect(file).not.toContain(eventId('1'));
  });

  it('should show the messages of the history without events', async() => {
    chat.loadMessages([
      {
        role:           'user',
        messageContent: 'Q',
        completed:      true
      },
      {
        role:            'assistant',
        messageContent:  'There is one pod.',
        tools:           [{
          toolName: 'show-yaml',
          input:    {}
        }],
        completed: true
      }
    ] as any);
    await flushPromises();

    expect(rows()).toStrictEqual(['user: Q', 'There is one pod.']);
    expect(wrapper.findAll('.ui-tool')).toHaveLength(1);
  });

  describe('thinking', () => {
    const thinkingEvents = () => wrapper.findAll('.chat-event').filter((e) => e.find('.icon-thinking-process').exists());
    const thinkingPart = (index: number, name: string) => thinkingEvents()[index].find(`[data-testid="rancher-ai-ui-chat-event-${ name }"]`);
    const thoughts = async() => {
      for (const e of thinkingEvents()) {
        if (!e.find('[data-testid="rancher-ai-ui-chat-event-details"]').exists()) {
          await e.find('[data-testid="rancher-ai-ui-chat-event-toggle"]').trigger('click');
        }
      }

      return thinkingEvents().map((_, i) => thinkingPart(i, 'thoughts').text());
    };
    const bubblesText = () => wrapper.findAll('.chat-message').map((m) => m.text()).join('\n');
    const resource = '<mcp-response>[{"namespace": "default", "kind": "Pod", "cluster": "local", "name": "nginx", "type": "pod"}]</mcp-response>';

    const reopen = async(history: object[]) => {
      const originalFetch = globalThis.fetch;

      globalThis.fetch = jest.fn().mockResolvedValue({
        ok:   true,
        json: async() => history.map((row) => ({
          createdAt: '2026-12-30T10:24:00Z',
          ...row
        }))
      }) as any;

      try {
        chat.loadMessages(await fetchMessages('c1'));
      } finally {
        globalThis.fetch = originalFetch;
      }
      await flushPromises();
    };

    // 'thinking' is a thinking Event, the texts are the bubbles
    it.each([
      ['one agent with a tool and two phases', `U> Q +tools ; <message> ; S1 agent rancher ; <think> ; "The user wants the pods." ; " I will list them." ; </think> ; S2 tool rancher listPods ; E2 10 ; ${ resource } ; <think> ; "There is only nginx." ; </think> ; "There is" ; " one pod." ; S3 ui-tools ; <processing-ui-tools/> ; UIT ; E3 6 1380 ; E1 5741 220 ; </message>`,
        ['user: Q', 'S1', 'thinking', 'S2', 'thinking', 'There is one pod.', 'S3'], ['The user wants the pods. I will list them.', 'There is only nginx.']],
      ['a supervisor', 'U> Q ; <message> ; <think> ; "The rancher agent can do this." ; </think> ; S1 agent rancher Q ; S2 tool rancher listPods ; E2 4 ; MCP ; E1 16 220 ; <think> ; "Now I can answer." ; </think> ; "There is one pod." ; </message>',
        ['user: Q', 'thinking', 'S1', 'S2', 'thinking', 'There is one pod.'], ['The rancher agent can do this.', 'Now I can answer.']],
      ['a plan with two tasks', 'U> Q ; <message> ; P run wait run ; S1 agent rancher T1 ; <think> ; "One" ; </think> ; "Result 1." ; E1 6 110 ; P done wait run ; </message> ; <message> ; P done run run ; S2 agent fleet T2 ; <think> ; "Two" ; </think> ; "Result 2." ; E2 6 110 ; P done done done ; </message> ; <message> ; <think> ; "Three" ; </think> ; "Final answer." ; </message>',
        ['user: Q', 'plan', 'S1', 'thinking', 'Result 1.', 'S2', 'thinking', 'Result 2.', 'thinking', 'Final answer.'], ['One', 'Two', 'Three']],
      ['a confirmation', 'U> Q ; <message> ; S1 agent rancher ; <think> ; "Before" ; </think> ; CONF ; E1 8 110 ; </message> ; U> yes ; <message> ; S2 agent rancher ; <think> ; "After" ; </think> ; "Scaled." ; E2 12 110 ; </message>',
        ['user: Q', 'S1', 'thinking', 'confirmation', 'S2', 'thinking', 'Scaled.'], ['Before', 'After']],
      ['a text between two phases', 'U> Q ; <message> ; <think>One</think>First. ; <think>Two</think>Second. ; </message>',
        ['user: Q', 'thinking', 'First.', 'thinking', 'Second.'], ['One', 'Two']],
    ])('should show the thinking events of %s where they arrived', async(_, traffic, expected, expectedThoughts) => {
      await play(traffic);

      expect(rows()).toStrictEqual(expected);
      expect(running()).toHaveLength(0);
      expect(thinkingEvents().every((_, i) => /^\d+ms$/.test(thinkingPart(i, 'duration').text()))).toBe(true);
      expect(await thoughts()).toStrictEqual(expectedThoughts);
      expect(bubblesText()).not.toMatch(/think|${ expectedThoughts[0] }/i);
    });

    it.each([
      ['alone', '<think> ; Let me look. ; </think> ; One pod.'],
      ['with text', '"<think>\nLet me" ; " look.\n</think>\n\nOne" ; " pod."'],
      ['split', '<th ; ink>Let me look.</thi ; nk>One pod.'],
      ['split in single characters', [...'<think>Let me look.</think>One pod.'].map((c) => `"${ c }"`).join(' ; ')],
      ['all in one frame', '<think>Let me look.</think>One pod.'],
      ['with a start inside the phase', '<think>Let me <think>look.</think>One pod.'],
    ])('should give the same event and answer for tags that arrive %s', async(_, traffic) => {
      await play(`U> Q ; <message> ; ${ traffic } ; </message>`);

      expect(rows()).toStrictEqual(['user: Q', 'thinking', 'One pod.']);
      expect(await thoughts()).toStrictEqual(['Let me look.']);
      expect(chat.messages.value[1].messageContent).toBe('One pod.');
      expect(thinkingPart(0, 'duration').exists()).toBe(true);
    });

    it.each([
      ['more text', '"a <th" ; "e b"', ['a <the b']],
      ['an event', '"a <th" ; S1 agent rancher ; "b"', ['a <th', 'S1', 'b']],
      ['a confirmation', '"a <" ; CONF', ['a <']],
      ['a stop', '"a </think" ; STOP message-manual-stop', ['a </think', 'system']],
      ['the end of the message', '"a <"', ['a <']],
    ])('should not lose the possible start of a tag before %s', async(_, traffic, expected) => {
      await play(`<message> ; ${ traffic } ; </message>`);

      // The bubbles show the text as HTML
      const texts = [...chat.messages.value].map((m) => m.messageContent).join('');

      expect(rows()).toHaveLength(expected.length);
      expect(texts).toContain(expected.filter((row) => !['S1', 'confirmation', 'system'].includes(row)).join(''));
      expect(thinkingEvents()).toHaveLength(0);
    });

    it('should not lose the possible start of a tag when the socket closes', async() => {
      await play('<message> ; "a <th"');
      expect(chat.messages.value[0].messageContent).toBe('a ');

      chat.onclose();
      expect(chat.messages.value[0].messageContent).toBe('a <th');
    });

    it('should keep a possible start of a tag in the thoughts', async() => {
      await play('<message> ; <think> ; "a <" ; " b </" ; STOP message-manual-stop ; </message>');

      expect(await thoughts()).toStrictEqual(['a < b </']);
      expect(rows()).toStrictEqual(['thinking', 'system']);
    });

    it.each([
      ['a phase with only white space', '"<think>\n\n</think>" ; "\n\nOne pod."'],
      ['a phase with only white space, in small frames', '<think> ; "\n" ; " " ; </think> ; One pod.'],
      ['an end without start', 'One</think> ; " pod."'],
    ])('should show no event for %s', async(_, traffic) => {
      await play(`<message> ; ${ traffic } ; </message>`);

      expect(rows()).toStrictEqual(['One pod.']);
    });

    it('should show no event and no bubble for a message with only white space in a phase', async() => {
      await play('<message> ; <think> ; "\n\n" ; </think> ; </message>');

      expect(rows()).toStrictEqual([]);
    });

    it('should show the event while it runs, from the first thought to its end', async() => {
      jest.useFakeTimers({
        now:       new Date('2026-12-30T10:24:00Z'),
        doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'queueMicrotask', 'requestAnimationFrame']
      } as any);

      try {
        await play('U> Q ; <message> ; <think> ; "\n"');
        expect(rows()).toStrictEqual(['user: Q']);

        jest.setSystemTime(new Date('2026-12-30T10:24:01Z'));
        await play('"Let me"');

        expect(rows()).toStrictEqual(['user: Q', 'thinking']);
        expect(thinkingPart(0, 'title').text()).toBe('Thinking');
        expect(running()).toHaveLength(1);
        expect(thinkingPart(0, 'duration').exists()).toBe(false);
        expect(await thoughts()).toStrictEqual(['Let me']);
        expect(thinkingPart(0, 'startedAt').text()).toBe(new Date('2026-12-30T10:24:00Z').toLocaleTimeString());
        expect(thinkingPart(0, 'tokens').exists()).toBe(false);

        const element = thinkingEvents()[0].element;

        await play('" look."');
        expect(thinkingPart(0, 'thoughts').text()).toBe('Let me look.');

        jest.setSystemTime(new Date('2026-12-30T10:24:03Z'));
        await play('</think> ; "One pod."');

        expect(running()).toHaveLength(0);
        expect(thinkingPart(0, 'duration').text()).toMatch(/^3/);
        expect(thinkingEvents()[0].element).toBe(element);
        expect(thinkingPart(0, 'thoughts').text()).toBe('Let me look.');
      } finally {
        jest.useRealTimers();
      }
    });

    it.each([
      ['the start of a tool', 'S2 tool rancher listPods ; E2 4', ['S2']],
      ['the end of an agent', 'S1 agent rancher ; E1 4', ['S1']],
      ['the choice of UI tools', '<processing-ui-tools/>', []],
      ['a resource', 'MCP', []],
      ['a silent refresh', '<token-refresh>{"agent": "fleet"}</token-refresh>', []],
      ['the metadata of the agent', '<agent-metadata>{"agent": {"name": "rancher"}}</agent-metadata>', []],
      ['a plan', 'P run wait run', ['plan']],
      ['a sign-in', 'AUTH fleet ; U> confirmed', ['sign-in']],
    ])('should end a phase without end tag at %s', async(_, frame, expected) => {
      await play(`<message> ; <think> ; "I will list them." ; ${ frame }`);

      expect(running()).toHaveLength(0);
      expect(thinkingPart(0, 'duration').exists()).toBe(false);

      await play('One pod. ; </message>');

      expect(rows()).toStrictEqual(['thinking', ...expected, 'One pod.']);
      expect(await thoughts()).toStrictEqual(['I will list them.']);
    });

    it.each([
      ['a stop', 'STOP message-manual-stop ; </message>', ['system']],
      ['a stop of a plan', 'P wait wait cancelled ; STOP planning-manual-stop ; </message>', ['plan', 'system']],
      ['a new request', 'STOP new-request ; </message> ; <message> ; "Hello." ; </message>', ['Hello.']],
      ['an error', 'ERR ; </message>', ['error']],
      ['a failed sign-in', '<auth-error>{"message": "boom"}</auth-error> ; </message>', ['error']],
      ['a confirmation', 'CONF ; </message>', ['confirmation']],
      ['the end of the message', '</message>', []],
    ])('should end a phase without end tag at %s, without a bubble for the thoughts', async(_, frames, expected) => {
      await play(`<message> ; <think> ; "The user wants" ; ${ frames }`);

      expect(rows()).toStrictEqual(['thinking', ...expected]);
      expect(running()).toHaveLength(0);
      expect(thinkingPart(0, 'duration').exists()).toBe(false);
      expect(await thoughts()).toStrictEqual(['The user wants']);
    });

    it('should end an open phase when the socket closes, and not continue it in the next answer', async() => {
      await play('U> Q ; <message> ; <think> ; "The user wants"');
      expect(running()).toHaveLength(1);

      chat.onclose();
      await flushPromises();

      expect(running()).toHaveLength(0);
      expect(thinkingPart(0, 'duration').exists()).toBe(false);

      await play('U> Q2 ; <message> ; "Hello." ; </message>');

      expect(rows()).toStrictEqual(['user: Q', 'thinking', 'user: Q2', 'Hello.']);
    });

    it('should take a link inside a phase for a thought, and outside for a source link', async() => {
      const link = (name: string) => `<mcp-doclink>https://www.rancher.com/${ name }</mcp-doclink>`;

      await play(`<message> ; <think> ; "See" ; ${ link('thought') } ; </think>${ link('answer') } ; "One pod." ; </message>`);

      expect(chat.messages.value[0].sourceLinks).toStrictEqual(['https://www.rancher.com/answer']);
      expect((await thoughts())[0]).toContain('https://www.rancher.com/thought');
    });

    it('should show the resources of an answer without text', async() => {
      await play(`U> Q ; <message> ; <think> ; "Why" ; </think> ; ${ resource }`);
      expect(rows()).toStrictEqual(['user: Q', 'thinking']);

      await play('</message>');
      expect(rows()).toStrictEqual(['user: Q', 'thinking', 'no text']);
      expect(wrapper.findAll('.resources')).toHaveLength(1);
    });

    it('should show the events of thinking with a released AI agent', async() => {
      await play('U> Q ; <message> ; S1 agent rancher ; <think> ; "Let me look." ; </think> ; "One pod." ; </message>', createExpander({ withId: false }));

      expect(rows()).toStrictEqual(['user: Q', 'thinking', 'One pod.']);
      expect(await thoughts()).toStrictEqual(['Let me look.']);
    });

    it('should have no thoughts in copy and download', async() => {
      await play('U> Q ; <message> ; <think> ; "Let me look." ; </think> ; "One pod." ; </message>');

      const texts = [formatFileMessages({} as any, chat.messages.value), extractMessageText(chat.messages.value[1])];

      texts.forEach((text) => {
        expect(text).toContain('One pod.');
        expect(text).not.toMatch(/look|think/i);
      });
    });

    it.each([
      ['the new AI agent', [
        {
          role:    'user',
          message: 'List the pods'
        },
        {
          role:    'agent',
          message: `${ resource }There is one pod.`,
          tools:   [{
            toolName: 'show-yaml',
            input:    {}
          }]
        }
      ]],
      ['a released AI agent', [
        {
          role:    'user',
          message: 'List the pods'
        },
        {
          role:    'agent',
          message: '<think>\nThe user wants the pods.\n</think>\n'
        },
        {
          role:    'agent',
          message: `${ resource }<think>There is</think>There is one <think>only nginx.</think>pod.`,
          tools:   [{
            toolName: 'show-yaml',
            input:    {}
          }]
        },
        {
          role:    'agent',
          message: '<think>And now'
        }
      ]],
    ])('should show a chat of %s opened again without thoughts and empty bubbles', async(_, history) => {
      await reopen(history);

      expect(rows()).toStrictEqual(['user: List the pods', 'There is one pod.']);
      expect(wrapper.text()).not.toMatch(/think|only nginx|wants/i);
      expect(wrapper.findAll('.ui-tool')).toHaveLength(1);
      expect(wrapper.findAll('.resources')).toHaveLength(1);
    });

    it('should keep the rows of a chat opened again that have something left without their thoughts', async() => {
      const thoughtsOnly = '<think>Why</think>';

      await reopen([
        {
          role:    'agent',
          message: thoughtsOnly,
          tools:   [{
            toolName: 'show-yaml',
            input:    {}
          }]
        },
        {
          role:    'agent',
          message: `${ resource }${ thoughtsOnly }`
        },
        {
          role:    'agent',
          message: `${ thoughtsOnly }<mcp-doclink>https://www.rancher.com/why-rancher</mcp-doclink>`
        },
        {
          role:         'agent',
          message:      '<confirmation-response>{"type": "external", "name": "scale", "args": {"replicas": 2}}</confirmation-response>',
          confirmation: true
        },
        {
          role:    'agent',
          message: '',
          tools:   [],
          stopped: 'message-manual-stop'
        },
        {
          role:    'agent',
          message: '<think>Why',
          stopped: 'new-request'
        }
      ]);

      expect(rows()).toStrictEqual(['no text', 'no text', 'no text', 'confirmation', 'You stopped the previous response.']);
      expect(wrapper.findAll('.ui-tool')).toHaveLength(1);
      expect(wrapper.findAll('.resources')).toHaveLength(1);
      expect(wrapper.findAll('.chat-msg-source-tag')).toHaveLength(1);
    });
  });
});
