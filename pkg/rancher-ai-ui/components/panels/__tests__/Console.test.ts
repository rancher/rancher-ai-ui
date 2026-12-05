import { ref } from 'vue';
import { shallowMount } from '@vue/test-utils';
import Console from '../Console.vue';

jest.mock('@shell/composables/useI18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('vuex', () => ({ useStore: () => ({}) }));

jest.mock('../../../composables/useInputComposable', () => ({
  useInputComposable: () => ({
    inputText:         ref(''),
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
jest.mock('@components/Banner/Banner.vue', () => ({
  default:    {
    name:     'Banner',
    template: '<div />'
  }
}));
const mockIsSelecting = ref(false);
const mockToggleSelection = jest.fn();
let mockScreenshotOptions: { onSelect?: () => void } = {};

jest.mock('../../../composables/useScreenshotComposable', () => ({
  useScreenshotComposable: (options: { onSelect?: () => void } = {}) => {
    mockScreenshotOptions = options;

    return {
      isSelecting:     mockIsSelecting,
      toggleSelection: mockToggleSelection,
      stopSelection:   jest.fn(),
    };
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

const global = { directives: { 'clean-tooltip': jest.fn() } };

describe('Console.vue - token usage', () => {
  const tokenUsageRow = (wrapper: ReturnType<typeof shallowMount>) => wrapper.findComponent({ name: 'TokenUsage' }).element.parentElement!;

  it('should keep the token usage space but hide it until the chat starts', () => {
    const wrapper = shallowMount(Console, {
      props: { activeChatId: '' },
      global
    });

    expect(wrapper.findComponent({ name: 'TokenUsage' }).exists()).toBe(true);
    expect(tokenUsageRow(wrapper).classList).toContain('token-usage-placeholder');
  });

  it('should show the token usage of the started chat', () => {
    const usage = { totalTokens: 1800 };
    const wrapper = shallowMount(Console, {
      props: {
        activeChatId: 'chat-1',
        chatUsage:    usage
      } as any,
      global
    });

    expect(tokenUsageRow(wrapper).classList).not.toContain('token-usage-placeholder');
    expect(wrapper.findComponent({ name: 'TokenUsage' }).props('usage')).toStrictEqual(usage);
  });
});

describe('Console.vue - screenshot', () => {
  const screenshotButton = (wrapper: ReturnType<typeof shallowMount>) => wrapper.find('[data-testid="rancher-ai-ui-chat-console-screenshot"]');
  const hint = (wrapper: ReturnType<typeof shallowMount>) => wrapper.find('[data-testid="rancher-ai-ui-chat-console-screenshot-hint"]');

  beforeEach(() => {
    mockIsSelecting.value = false;
    mockToggleSelection.mockClear();
  });

  it('should render an accessible screenshot button that toggles the area selection', async() => {
    const wrapper = shallowMount(Console, { global });
    const button = screenshotButton(wrapper);

    expect(button.attributes('aria-label')).toBe('ai.console.actions.screenshot.start');

    await button.trigger('click');

    expect(mockToggleSelection).toHaveBeenCalledTimes(1);
    expect(hint(wrapper).exists()).toBe(false);
  });

  it('should render the search icon in the screenshot button', () => {
    const wrapper = shallowMount(Console, {
      global: {
        ...global,
        renderStubDefaultSlot: true
      }
    });
    const button = screenshotButton(wrapper);

    expect(button.find('i.icon-search').exists()).toBe(true);
    expect(button.find('i.icon-snapshot').exists()).toBe(false);
  });

  it('should focus the prompt textarea after an area is selected', () => {
    const wrapper = shallowMount(Console, {
      global,
      attachTo: document.body
    });

    mockScreenshotOptions.onSelect?.();

    expect(document.activeElement).toBe(wrapper.find('[data-testid="rancher-ai-ui-chat-input-textarea"]').element);

    wrapper.unmount();
  });

  it('should show the selection hint and cancel label while selecting', () => {
    mockIsSelecting.value = true;

    const wrapper = shallowMount(Console, { global });

    expect(hint(wrapper).exists()).toBe(true);
    expect(screenshotButton(wrapper).attributes('aria-label')).toBe('ai.console.actions.screenshot.cancel');
  });
});
