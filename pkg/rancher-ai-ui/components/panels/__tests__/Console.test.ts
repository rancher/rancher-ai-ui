import { ref } from 'vue';
import { shallowMount } from '@vue/test-utils';
import Console from '../Console.vue';

jest.mock('@shell/composables/useI18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('../../../utils/icon', () => ({ getIconWithFallback: (icon: string) => icon }));
jest.mock('vuex', () => ({ useStore: () => ({}) }));

const mockInputText = ref('');
const mockUpdateInput = jest.fn((value: string) => {
  mockInputText.value = value;
});

jest.mock('../../../composables/useInputComposable', () => ({
  useInputComposable: () => ({
    inputText:         mockInputText,
    updateInput:       mockUpdateInput,
    cleanInput:        (value: string) => value,
    cleanInputAndTags: (value: string) => value,
    setConsoleRef:     jest.fn(),
  })
}));

jest.mock('@components/RcButton/RcButton.vue', () => ({
  default:    {
    name:     'RcButton',
    template: '<button><slot /></button>'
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

describe('Console.vue - voice input', () => {
  class FakeRecognition {
    static instances: FakeRecognition[] = [];

    lang = '';
    continuous = false;
    interimResults = false;
    maxAlternatives = 1;
    onresult: any = null;
    onerror: any = null;
    onend: any = null;
    start = jest.fn();
    stop = jest.fn(() => this.onend?.());
    abort = jest.fn();

    constructor() {
      FakeRecognition.instances.push(this);
    }

    emitFinal(transcript: string) {
      this.onresult?.({
        resultIndex: 0,
        results:     [Object.assign([{ transcript }], { isFinal: true })]
      });
    }
  }

  const voiceButtonSelector = '[data-testid="rancher-ai-ui-chat-console-voice-input"]';

  const mountConsole = (props: Record<string, any> = {}) => shallowMount(Console, {
    props,
    global: { directives: { 'clean-tooltip': jest.fn() } }
  });

  beforeEach(() => {
    FakeRecognition.instances = [];
    mockInputText.value = '';
    mockUpdateInput.mockClear();
    (window as any).webkitSpeechRecognition = FakeRecognition;
  });

  afterEach(() => {
    delete (window as any).webkitSpeechRecognition;
  });

  it('should hide the voice input button when speech recognition is not supported', () => {
    delete (window as any).webkitSpeechRecognition;

    const wrapper = mountConsole();

    expect(wrapper.find(voiceButtonSelector).exists()).toBe(false);
  });

  it('should toggle listening state when clicking the voice input button', async() => {
    const wrapper = mountConsole();
    const button = wrapper.find(voiceButtonSelector);

    expect(button.attributes('aria-pressed')).toBe('false');
    expect(button.attributes('aria-label')).toBe('ai.console.actions.voice.start');

    await button.trigger('click');

    expect(FakeRecognition.instances[0].start).toHaveBeenCalled();
    expect(button.attributes('aria-pressed')).toBe('true');
    expect(button.attributes('aria-label')).toBe('ai.console.actions.voice.stop');
    expect(button.classes()).toContain('listening');

    await button.trigger('click');

    expect(FakeRecognition.instances[0].stop).toHaveBeenCalled();
    expect(button.attributes('aria-pressed')).toBe('false');
  });

  it('should append the transcript to the input without sending the message', async() => {
    mockInputText.value = 'Hello';

    const wrapper = mountConsole();

    await wrapper.find(voiceButtonSelector).trigger('click');
    FakeRecognition.instances[0].emitFinal('list pods');
    await wrapper.vm.$nextTick();

    expect(mockUpdateInput).toHaveBeenCalledWith('Hello list pods');
    expect((wrapper.find('textarea').element as HTMLTextAreaElement).value).toBe('Hello list pods');
    expect(wrapper.emitted('input:content')).toBeUndefined();
  });

  it('should disable the voice input button and stop listening when the console is disabled', async() => {
    const wrapper = mountConsole();

    await wrapper.find(voiceButtonSelector).trigger('click');
    await wrapper.setProps({ disabled: true } as any);

    const button = wrapper.find(voiceButtonSelector);

    expect(button.attributes('disabled')).toBeDefined();
    expect(FakeRecognition.instances[0].abort).toHaveBeenCalled();
    expect(button.attributes('aria-pressed')).toBe('false');
  });

  it('should stop listening when the active chat changes', async() => {
    const wrapper = mountConsole({ activeChatId: 'chat-1' });

    await wrapper.find(voiceButtonSelector).trigger('click');
    await wrapper.setProps({ activeChatId: 'chat-2' } as any);

    expect(FakeRecognition.instances[0].abort).toHaveBeenCalled();
    expect(wrapper.find(voiceButtonSelector).attributes('aria-pressed')).toBe('false');
  });

  it('should show a permission denied message when microphone access is denied', async() => {
    const wrapper = mountConsole();

    await wrapper.find(voiceButtonSelector).trigger('click');
    FakeRecognition.instances[0].onerror({ error: 'not-allowed' });
    FakeRecognition.instances[0].onend();
    await wrapper.vm.$nextTick();

    const error = wrapper.find('[data-testid="rancher-ai-ui-chat-console-voice-input-error"]');

    expect(error.exists()).toBe(true);
    expect(error.text()).toBe('ai.console.actions.voice.permissionDenied');
    expect(wrapper.find(voiceButtonSelector).attributes('aria-pressed')).toBe('false');
  });
});
