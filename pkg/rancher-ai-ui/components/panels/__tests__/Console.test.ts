import { ref } from 'vue';
import { shallowMount } from '@vue/test-utils';
import Console from '../Console.vue';

const mockInputText = ref('');

jest.mock('@shell/composables/useI18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('vuex', () => ({ useStore: () => ({}) }));

jest.mock('../../../composables/useInputComposable', () => ({
  useInputComposable: () => ({
    inputText:         mockInputText,
    updateInput:       jest.fn(),
    cleanInput:        (value: string) => value,
    cleanInputAndTags: (value: string) => value,
    setConsoleRef:     jest.fn(),
  })
}));

jest.mock('@components/RcButton/RcButton.vue', () => ({
  default:    {
    name:     'RcButton',
    template: '<button />'
  }
}));
jest.mock('../../agent/SelectAgent.vue', () => ({
  default:    {
    name:     'SelectAgent',
    template: '<div />'
  }
}));
jest.mock('../../console/LlmModelLabel.vue', () => ({
  default:    {
    name:     'LlmModelLabel',
    template: '<div />'
  }
}));
jest.mock('../../console/VerifyResultsDisclaimer.vue', () => ({
  default:    {
    name:     'VerifyResultsDisclaimer',
    template: '<div />'
  }
}));
jest.mock('../../console/TokenUsage.vue', () => ({
  __esModule: true,
  default:    {
    name:     'TokenUsage',
    props:    ['usage', 'agents'],
    template: '<div />'
  }
}));

describe('Console.vue - token usage', () => {
  const tokenUsageRow = (wrapper: ReturnType<typeof shallowMount>) => wrapper.findComponent({ name: 'TokenUsage' }).element.parentElement!;

  it('should keep the token usage space but hide it until the chat starts', () => {
    const wrapper = shallowMount(Console, { props: { activeChatId: '' } });

    expect(wrapper.findComponent({ name: 'TokenUsage' }).exists()).toBe(true);
    expect(tokenUsageRow(wrapper).classList).toContain('token-usage-placeholder');
  });

  it('should show the token usage of the started chat', () => {
    const usage = { totalTokens: 1800 };
    const wrapper = shallowMount(Console, {
      props: {
        activeChatId: 'chat-1',
        chatUsage:    usage
      } as any
    });

    expect(tokenUsageRow(wrapper).classList).not.toContain('token-usage-placeholder');
    expect(wrapper.findComponent({ name: 'TokenUsage' }).props('usage')).toStrictEqual(usage);
  });
});

describe('Console.vue - send button', () => {
  const sendButton = '[data-testid="rancher-ai-ui-chat-console-send-message"]';
  const stopButton = '[data-testid="rancher-ai-ui-chat-console-stop-message"]';

  const mountConsole = (props = {}) => shallowMount(Console, {
    props:  props as any,
    global: { stubs: { RcButton: { template: '<button><slot /></button>' } } }
  });

  afterEach(() => {
    mockInputText.value = '';
  });

  it.each([
    ['enabled with text', 'User request', false, false],
    ['disabled by an empty input', '', false, true],
    ['disabled with the console', 'User request', true, true],
  ])('should show the play icon when %s', (_, text, disabled, isButtonDisabled) => {
    mockInputText.value = text;

    const button = mountConsole({ disabled }).find(sendButton);

    expect(button.attributes('disabled') !== undefined).toBe(isButtonDisabled);
    expect(button.find('i').classes()).toStrictEqual(['icon', 'icon-lg', 'icon-play']);
  });

  it('should be replaced by the stop button while a response is pending, then be back with the play icon', async() => {
    const wrapper = mountConsole({ pendingResponse: { id: '1' } });

    expect(wrapper.find(sendButton).exists()).toBe(false);
    expect(wrapper.find(stopButton).find('i').classes()).not.toContain('icon-play');

    await wrapper.setProps({ pendingResponse: null } as any);

    expect(wrapper.find(stopButton).exists()).toBe(false);
    expect(wrapper.find(sendButton).find('i').classes()).toContain('icon-play');
  });
});
