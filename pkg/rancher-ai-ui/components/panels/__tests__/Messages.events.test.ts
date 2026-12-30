import fs from 'fs';
import { computed, defineComponent, h } from 'vue';
import { createStore, Store } from 'vuex';
import { DOMWrapper, flushPromises, mount, VueWrapper } from '@vue/test-utils';
import Messages from '../Messages.vue';
import chatStore from '../../../store/chat';
import { useChatMessageComposable } from '../../../composables/useChatMessageComposable';
import { Agent } from '../../../types';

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
jest.mock('../../../composables/useLocalStorageComposable', () => ({ useLocalStorageComposable: () => ({ get: () => true }) }));
jest.mock('../../../composables/useAIAgentApiComposable', () => ({ useAIAgentApiComposable: () => ({ fetchChatUsage: jest.fn() }) }));
jest.mock('../../../composables/useToolsComposable', () => ({ useToolsComposable: () => ({ toolsSelector: { value: {} } }) }));
jest.mock('../../../composables/useContextComposable', () => ({ useContextComposable: () => ({ selectedContext: { value: [] } }) }));
jest.mock('../../message/index.vue', () => ({
  __esModule: true,
  default:    {
    name:     'MessageComponent',
    props:    ['message'],
    template: '<div class="bubble" v-html="message.formattedMessageContent" />'
  }
}));
jest.mock('../../message/template/Planning.vue', () => ({
  __esModule: true,
  default:    { template: '<div class="planning" />' }
}));
jest.mock('../../message/template/Welcome.vue', () => ({
  __esModule: true,
  default:    { template: '<div />' }
}));

const EVENT = '[data-testid^="rancher-ai-ui-chat-event-"].chat-event';

const agents = [{
  name:        'rancher',
  displayName: 'Rancher Agent'
}] as Agent[];

const start = (event: object) => `<processing-subagent-start>${ JSON.stringify(event) }</processing-subagent-start>`;
const end = (event: object) => `<processing-subagent-end>${ JSON.stringify(event) }</processing-subagent-end>`;

// Examples of the contract with the AI agent
const agentEvent = {
  id:        'e1',
  type:      'agent',
  name:      'rancher',
  query:     'List the pods',
  startedAt: '2026-12-30T09:54:38.533Z'
};
const toolEvent = {
  id:        'e2',
  type:      'tool',
  name:      'rancher',
  tool:      'listPods',
  startedAt: '2026-12-30T09:54:39.539Z'
};
const uiToolsEvent = {
  id:        'e3',
  type:      'ui-tools',
  name:      '',
  startedAt: '2026-12-30T09:54:43.581Z'
};
const confirmation = '<confirmation-response>{"type": "external", "name": "scale", "args": {"replicas": 2}}</confirmation-response>';

describe('Messages.vue - chat events', () => {
  let store: Store<any>;
  let wrapper: VueWrapper<any>;
  let chat: ReturnType<typeof useChatMessageComposable>;

  const receive = async(...frames: string[]) => {
    for (const data of frames) {
      await chat.onmessage({ data } as MessageEvent);
    }
    await flushPromises();
  };

  const events = () => wrapper.findAll(EVENT);
  const event = (id: string) => wrapper.find(`[data-testid="rancher-ai-ui-chat-event-${ id }"]`);
  const part = (row: DOMWrapper<Element>, name: string) => row.find(`[data-testid="rancher-ai-ui-chat-event-${ name }"]`);
  const toggle = (row: DOMWrapper<Element>) => part(row, 'toggle').trigger('click');
  const bubbles = () => wrapper.findAll('.bubble');
  const order = () => wrapper.findAll(`${ EVENT }, .bubble, .planning`).map((e) => e.attributes('data-testid')?.replace('rancher-ai-ui-chat-event-', '') || e.classes()[0]);

  beforeEach(() => {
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
      }
    });
    store.commit('rancher-ai-ui/chat/setMetadata', { chatId: 'c1' });

    wrapper = mount(defineComponent({
      setup() {
        chat = useChatMessageComposable('chat-1', computed(() => true), computed(() => agents), computed(() => ''), jest.fn());

        return () => h(Messages, {
          activeChatId:    'c1',
          messages:        chat.messages.value,
          processingState: chat.processingState.value,
          agents,
        });
      }
    }), {
      global: {
        plugins:    [store],
        directives: { 'clean-html': {} }
      }
    });
  });

  afterEach(() => wrapper.unmount());

  it('should show a running event before the answer has any text', async() => {
    await receive('<message>', start(agentEvent));

    expect(events()).toHaveLength(1);
    expect(event('e1').text()).toBe('Rancher Agent');
    expect(part(event('e1'), 'running').attributes('aria-label')).toBe('Running');
    expect(part(event('e1'), 'duration').exists()).toBe(false);
    expect(bubbles()).toHaveLength(0);
    expect(chat.processingState.value).toStrictEqual({ phase: 'generatingResponse' });
  });

  it('should show the events of a supervisor request around its bubble, in the order of their starts', async() => {
    await receive(
      '<message>',
      start(agentEvent),
      start(toolEvent),
      end({
        ...toolEvent,
        durationMs: 830
      }),
      '<mcp-response>[{"namespace": "default", "kind": "Pod", "cluster": "local", "name": "nginx", "type": "pod"}]</mcp-response>',
      end({
        ...agentEvent,
        durationMs: 4230,
        tokens:     220
      }),
      'There is one pod.',
      start(uiToolsEvent),
      '<processing-ui-tools/>'
    );

    expect(chat.processingState.value).toStrictEqual({ phase: 'processingTools' });

    await receive(
      '<ui-tools>[{"toolName": "show-yaml", "input": {}}]</ui-tools>',
      end({
        ...uiToolsEvent,
        durationMs: 1200,
        tokens:     320
      }),
      '</message>'
    );

    expect(order()).toStrictEqual(['e1', 'e2', 'bubble', 'e3']);
    expect(wrapper.find(`.bubble ${ EVENT }`).exists()).toBe(false);
    expect(bubbles()[0].text()).toBe('There is one pod.');

    expect(part(event('e1'), 'duration').text()).toBe('4s');
    expect(part(event('e2'), 'tool').text()).toBe('listPods');
    expect(part(event('e2'), 'duration').text()).toBe('830ms');
    expect(event('e2').text()).toContain('Rancher Agent');
    expect(event('e3').text()).toContain('UI tools selection');

    const icons = ['e1', 'e2', 'e3'].map((id) => part(event(id), 'icon').classes().join(' '));

    expect(new Set(icons).size).toBe(3);
  });

  it('should match interleaved ends by id and ignore an unknown one', async() => {
    const first = {
      ...agentEvent,
      query: 'Q1'
    };
    const second = {
      ...agentEvent,
      id:    'e2',
      name:  'fleet',
      query: 'Q2'
    };

    await receive('<message>', start(first), start(second), end({
      ...second,
      durationMs: 1200,
      tokens:     110
    }), end({
      ...first,
      id:         'unknown',
      durationMs: 9000
    }));

    expect(events()).toHaveLength(2);
    expect(part(event('e1'), 'running').exists()).toBe(true);
    expect(part(event('e2'), 'running').exists()).toBe(false);
    expect(part(event('e2'), 'duration').text()).toBe('1s');
    // No agent has this name
    expect(event('e2').text()).toContain('fleet');
  });

  it('should expand and collapse the details', async() => {
    await receive('<message>', start(agentEvent), end({
      ...agentEvent,
      durationMs: 4230,
      tokens:     1220
    }));

    const row = event('e1');

    expect(part(row, 'toggle').element.tagName).toBe('BUTTON');
    expect(part(row, 'toggle').attributes('aria-expanded')).toBe('false');
    expect(part(row, 'details').exists()).toBe(false);

    await toggle(row);

    expect(part(row, 'toggle').attributes('aria-expanded')).toBe('true');
    expect(part(row, 'query').text()).toBe('List the pods');
    expect(part(row, 'startedAt').text()).toBe(new Date(agentEvent.startedAt).toLocaleTimeString());
    expect(part(row, 'tokens').text()).toBe((1220).toLocaleString());

    await toggle(row);

    expect(part(row, 'toggle').attributes('aria-expanded')).toBe('false');
    expect(part(row, 'details').exists()).toBe(false);
  });

  it('should show the event of a refused confirmation without a bubble and without tokens', async() => {
    await receive('<message>', start(agentEvent), end({
      ...agentEvent,
      durationMs: 4
    }), '</message>');

    expect(events()).toHaveLength(1);
    expect(bubbles()).toHaveLength(0);
    expect(part(event('e1'), 'duration').text()).toBe('4ms');

    await toggle(event('e1'));

    expect(part(event('e1'), 'startedAt').exists()).toBe(true);
    expect(part(event('e1'), 'tokens').exists()).toBe(false);
  });

  it('should apply an end that comes after the confirmation request', async() => {
    await receive('<message>', start(agentEvent), confirmation, end({
      ...agentEvent,
      durationMs: 2100,
      tokens:     110
    }), '</message>');

    expect(part(event('e1'), 'duration').text()).toBe('2s');
    expect(bubbles()).toHaveLength(1);
    expect(chat.processingState.value).toStrictEqual({ phase: 'awaitingConfirmation' });
  });

  it('should show the events of a message with a plan', async() => {
    await receive(
      '<message>',
      '<plan>{"tasks": [{"task": "T1", "additionalInfo": "", "status": "in_progress", "agent": "rancher"}], "approval": false, "status": "in_progress", "awaitingInput": false}</plan>',
      start({
        ...agentEvent,
        query: 'T1'
      })
    );

    // The bubble shows that the answer is on its way
    expect(order()).toStrictEqual(['planning', 'e1', 'bubble']);
  });

  it.each([
    ['a stop', () => receive('<stop-message>{"reason": "message-manual-stop"}</stop-message>', '</message>')],
    ['an error', () => receive('<error>{"message": "boom"}</error>', '</message>')],
    ['a closed socket', async() => {
      chat.onclose();
      await flushPromises();
    }],
  ])('should not show an event without end as running after %s', async(_, finish) => {
    await receive('<message>', start(agentEvent), start(toolEvent));

    expect(wrapper.findAll('[data-testid="rancher-ai-ui-chat-event-running"]')).toHaveLength(2);

    await finish();

    expect(events()).toHaveLength(2);
    expect(wrapper.find('[data-testid="rancher-ai-ui-chat-event-running"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="rancher-ai-ui-chat-event-duration"]').exists()).toBe(false);

    await toggle(event('e1'));

    expect(part(event('e1'), 'tokens').exists()).toBe(false);
  });

  it('should show no event with the released AI agent', async() => {
    const released = {
      name:  'rancher',
      query: 'List the pods'
    };

    await receive('<message>', start(released), end(released), 'There is one pod.', '</message>');

    expect(events()).toHaveLength(0);
    expect(bubbles()[0].text()).toBe('There is one pod.');
  });

  it('should keep the chat scrolled to the bottom when an event starts below the text', async() => {
    await receive('<message>', 'Hello', '</message>', '<message>', 'There is one pod.');
    // The chat scrolls to the bottom once after it was opened, in the next frame
    await new Promise(requestAnimationFrame);

    const panel = wrapper.find('[data-testid="rancher-ai-ui-chat-messages"]').element;

    Object.defineProperty(panel, 'scrollHeight', { value: 500 });
    panel.scrollTop = 0;

    await receive(start(uiToolsEvent));

    expect(panel.scrollTop).toBe(500);

    // Reading the details or the end of the event does not move the chat
    panel.scrollTop = 0;
    await toggle(event('e3'));
    await receive(end({
      ...uiToolsEvent,
      durationMs: 1200
    }));

    expect(panel.scrollTop).toBe(0);
  });
});
