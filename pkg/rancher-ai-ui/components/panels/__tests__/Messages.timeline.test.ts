import fs from 'fs';
import { computed, defineComponent, h } from 'vue';
import { createStore, Store } from 'vuex';
import { DOMWrapper, flushPromises, mount, VueWrapper } from '@vue/test-utils';
import Messages from '../Messages.vue';
import chatStore from '../../../store/chat';
import { useChatMessageComposable } from '../../../composables/useChatMessageComposable';
import { Agent, ConfirmationStatus, Message } from '../../../types';
import { formatFileMessages } from '../../../utils/format';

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

  const mountChat = () => {
    wrapper = mount(defineComponent({
      setup() {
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
    if (row.find('[data-testid="rancher-ai-ui-chat-message-thinking-label"]').exists()) {
      return 'thinking';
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
    ['7.7 confirmation in a plan, refused', 'U> Q ; <message> ; P run wait run ; S1 agent rancher T1 ; E1 5 110 ; CONF ; </message> ; U> no ; <message> ; S2 agent rancher T1 ; E2 4 ; P cancelled wait cancelled +retry ; </message>',
      ['user: Q', 'plan', 'S1', 'confirmation', 'S2']],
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

  it('should show thoughts where they arrived', async() => {
    await play('U> Q ; <message> ; <think> ; "Why" ; </think> ; S1 agent rancher ; <think> ; "Because" ; </think> ; "Hello." ; </message>');

    expect(rows()).toStrictEqual(['user: Q', 'no text', 'S1', 'Hello.']);

    await wrapper.findAll('.chat-message')[1].find('.inline-button').trigger('click');
    await flushPromises();

    const [, first, last] = wrapper.findAll('.chat-message');

    expect(first.text()).toContain('Why');
    expect(first.text()).not.toContain('Because');
    expect(last.text()).toContain('Because');
    // The text of a row is not written back to the message
    expect(chat.messages.value[1].messageContent).toBe('Hello.');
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
        thinkingContent: '',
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
});
