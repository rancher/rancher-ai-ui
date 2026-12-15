import { nextTick, ref } from 'vue';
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
const mockStartSelection = jest.fn();
let mockSnapshotOptions: { onSelect?: () => void } = {};

jest.mock('../../../composables/useSnapshotComposable', () => ({
  useSnapshotComposable: (options: { onSelect?: () => void } = {}) => {
    mockSnapshotOptions = options;

    return {
      isSelecting:     mockIsSelecting,
      startSelection:  mockStartSelection,
      stopSelection:   jest.fn(),
    };
  }
}));
jest.mock('../../console/AddContext.vue', () => ({
  __esModule: true,
  default:    {
    name:     'AddContext',
    props:    ['options', 'disabled', 'active'],
    emits:    ['select'],
    template: '<div />'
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

describe('Console.vue - add context', () => {
  const addContext = (wrapper: ReturnType<typeof shallowMount>) => wrapper.findComponent({ name: 'AddContext' });
  const hint = (wrapper: ReturnType<typeof shallowMount>) => wrapper.find('[data-testid="rancher-ai-ui-chat-console-snapshot-hint"]');

  beforeEach(() => {
    mockIsSelecting.value = false;
    mockStartSelection.mockClear();
  });

  it('should render the add context control on the left-hand side of the prompt with the snapshot option', () => {
    const wrapper = shallowMount(Console, { global });
    const manualContextActions = wrapper.find('[data-testid="rancher-ai-ui-chat-console-manual-context-actions"]');

    expect(manualContextActions.exists()).toBe(true);
    expect(manualContextActions.element).toBe(wrapper.find('.chat-input-options').element.firstElementChild);
    expect(addContext(wrapper).props('options')).toStrictEqual([
      {
        id:    'snapshot',
        label: 'ai.console.addContext.snapshot',
        icon:  'icon-snapshot'
      }
    ]);
    expect(addContext(wrapper).props('active')).toBe(false);
    expect(wrapper.find('[data-testid="rancher-ai-ui-chat-console-snapshot"]').exists()).toBe(false);
  });

  it('should disable the add context control when the console is disabled', () => {
    const wrapper = shallowMount(Console, {
      props: { disabled: true },
      global
    });

    expect(addContext(wrapper).props('disabled')).toBe(true);
  });

  it('should start the snapshot area selection when the snapshot option is selected', async() => {
    const wrapper = shallowMount(Console, { global });

    addContext(wrapper).vm.$emit('select', 'snapshot');
    await nextTick();

    expect(mockStartSelection).toHaveBeenCalledTimes(1);
    expect(hint(wrapper).exists()).toBe(false);
  });

  it('should focus the prompt textarea after an area is selected', () => {
    const wrapper = shallowMount(Console, {
      global,
      attachTo: document.body
    });

    mockSnapshotOptions.onSelect?.();

    expect(document.activeElement).toBe(wrapper.find('[data-testid="rancher-ai-ui-chat-input-textarea"]').element);

    wrapper.unmount();
  });

  it('should show the selection hint and mark the add context control as active while selecting', () => {
    mockIsSelecting.value = true;

    const wrapper = shallowMount(Console, { global });

    expect(hint(wrapper).exists()).toBe(true);
    expect(addContext(wrapper).props('active')).toBe(true);
  });
});
