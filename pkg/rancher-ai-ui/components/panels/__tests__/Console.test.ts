import { nextTick, ref } from 'vue';
import { shallowMount } from '@vue/test-utils';
import Console from '../Console.vue';

jest.mock('@shell/composables/useI18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('vuex', () => ({ useStore: () => ({}) }));

const mockInputText = ref('');
const mockUpdateInput = jest.fn();
const mockSetConsoleRef = jest.fn();

jest.mock('../../../composables/useInputComposable', () => ({
  useInputComposable: () => ({
    inputText:         mockInputText,
    updateInput:       mockUpdateInput,
    cleanInput:        (value: string) => value,
    cleanInputAndTags: (value: string) => value,
    setConsoleRef:     mockSetConsoleRef,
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
const mockClipboardText = ref('');
const mockUploadError = ref<string | null>(null);
const mockRefreshClipboard = jest.fn();
const mockAddFile = jest.fn();
const mockAddClipboard = jest.fn();

jest.mock('../../../composables/useUploadContextComposable', () => ({
  useUploadContextComposable: () => ({
    clipboardText:    mockClipboardText,
    error:            mockUploadError,
    clearError:       () => {
      mockUploadError.value = null;
    },
    refreshClipboard: mockRefreshClipboard,
    addFile:          mockAddFile,
    addClipboard:     mockAddClipboard,
  })
}));
jest.mock('../../console/AddContext.vue', () => ({
  __esModule: true,
  default:    {
    name:     'AddContext',
    props:    ['options', 'disabled', 'active'],
    emits:    ['select', 'open'],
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

describe('Console.vue - speech recognition', () => {
  class FakeSpeechRecognition {
    static instances: FakeSpeechRecognition[] = [];

    onresult: any = null;
    onerror: any = null;
    onend: any = null;
    start = jest.fn();
    stop = jest.fn();
    abort = jest.fn();

    constructor() {
      FakeSpeechRecognition.instances.push(this);
    }
  }

  const speechButton = (wrapper: ReturnType<typeof shallowMount>) => wrapper.find('[data-testid="rancher-ai-ui-chat-console-speech-toggle"]');
  const click = async(wrapper: ReturnType<typeof shallowMount>) => {
    speechButton(wrapper).element.dispatchEvent(new Event('click'));
    await nextTick();
  };
  const mountConsole = (props: Record<string, any> = {}) => shallowMount(Console, {
    props:  props as any,
    global: { directives: { 'clean-tooltip': jest.fn() } }
  });

  beforeEach(() => {
    FakeSpeechRecognition.instances = [];
    mockInputText.value = '';
    mockUpdateInput.mockClear();
    (window as any).SpeechRecognition = FakeSpeechRecognition;
  });

  afterEach(() => {
    delete (window as any).SpeechRecognition;
  });

  it('should hide the microphone button when speech recognition is not supported', () => {
    delete (window as any).SpeechRecognition;

    const wrapper = mountConsole();

    expect(speechButton(wrapper).exists()).toBe(false);
    expect(wrapper.find('[data-testid="rancher-ai-ui-chat-console-send-message"]').exists()).toBe(true);
  });

  it('should toggle listening when clicking the microphone button', async() => {
    const wrapper = mountConsole();

    expect(speechButton(wrapper).attributes('aria-pressed')).toBe('false');
    expect(speechButton(wrapper).attributes('aria-label')).toBe('ai.console.actions.speech.start');

    await click(wrapper);

    const recognition = FakeSpeechRecognition.instances[0];

    expect(recognition.start).toHaveBeenCalled();
    expect(speechButton(wrapper).attributes('aria-pressed')).toBe('true');
    expect(speechButton(wrapper).attributes('aria-label')).toBe('ai.console.actions.speech.stop');
    expect(speechButton(wrapper).classes()).toContain('listening');

    await click(wrapper);

    expect(recognition.stop).toHaveBeenCalled();
    expect(speechButton(wrapper).attributes('aria-pressed')).toBe('false');
  });

  it.each(['Enter', ' '])('should toggle listening when pressing "%s" on the microphone button', async(key) => {
    const wrapper = mountConsole();
    const press = async(repeat = false) => {
      speechButton(wrapper).element.dispatchEvent(new KeyboardEvent('keydown', {
        key,
        repeat,
        cancelable: true
      }));
      await nextTick();
    };

    await press();

    const recognition = FakeSpeechRecognition.instances[0];

    expect(recognition.start).toHaveBeenCalledTimes(1);
    expect(speechButton(wrapper).attributes('aria-pressed')).toBe('true');
    expect(speechButton(wrapper).attributes('aria-label')).toBe('ai.console.actions.speech.stop');

    await press(true);

    expect(speechButton(wrapper).attributes('aria-pressed')).toBe('true');

    await press();

    expect(recognition.stop).toHaveBeenCalled();
    expect(speechButton(wrapper).attributes('aria-pressed')).toBe('false');
    expect(speechButton(wrapper).attributes('aria-label')).toBe('ai.console.actions.speech.start');
  });

  it('should show the spoken words in the input as they are recognized, without sending them', async() => {
    mockInputText.value = 'Hello';

    const wrapper = mountConsole();

    await click(wrapper);

    const recognition = FakeSpeechRecognition.instances[0];
    const emitResult = (transcript: string, isFinal: boolean) => {
      const result: any = [{ transcript }];

      result.isFinal = isFinal;
      recognition.onresult({
        resultIndex: 0,
        results:     [result]
      });
    };

    emitResult('show', false);
    expect(mockUpdateInput).toHaveBeenLastCalledWith('Hello show');
    expect(speechButton(wrapper).attributes('aria-pressed')).toBe('true');

    emitResult('show me the pods', false);
    expect(mockUpdateInput).toHaveBeenLastCalledWith('Hello show me the pods');

    emitResult('show me the pods', true);
    await nextTick();

    expect(mockUpdateInput).toHaveBeenLastCalledWith('Hello show me the pods');
    expect(recognition.stop).toHaveBeenCalled();
    expect(speechButton(wrapper).attributes('aria-pressed')).toBe('false');
    expect(wrapper.emitted('input:content')).toBeUndefined();
  });

  it('should reset the listening state and show an error when recognition fails', async() => {
    const wrapper = mountConsole();

    await click(wrapper);
    FakeSpeechRecognition.instances[0].onerror({ error: 'not-allowed' });
    await nextTick();

    expect(speechButton(wrapper).attributes('aria-pressed')).toBe('false');

    const banner = wrapper.find('[data-testid="rancher-ai-ui-chat-console-speech-error"]');

    expect(banner.exists()).toBe(true);
    expect(banner.attributes('label')).toBe('ai.console.speech.errors.notAllowed');
  });

  describe('no speech warning', () => {
    const speechBanner = (wrapper: ReturnType<typeof shallowMount>) => wrapper.find('[data-testid="rancher-ai-ui-chat-console-speech-error"]');
    const showNoSpeech = async(wrapper: ReturnType<typeof shallowMount>) => {
      await click(wrapper);
      FakeSpeechRecognition.instances[FakeSpeechRecognition.instances.length - 1].onerror({ error: 'no-speech' });
      await nextTick();
    };

    it('should be shown as a warning', async() => {
      const wrapper = mountConsole();

      await showNoSpeech(wrapper);

      expect(speechBanner(wrapper).attributes('label')).toBe('ai.console.speech.errors.noSpeech');
      expect(speechBanner(wrapper).attributes('color')).toBe('warning');
    });

    it('should be cleared when clicking the send button', async() => {
      const wrapper = mountConsole();

      await showNoSpeech(wrapper);
      wrapper.find('[data-testid="rancher-ai-ui-chat-console-send-message"]').element.dispatchEvent(new Event('click'));
      await nextTick();

      expect(speechBanner(wrapper).exists()).toBe(false);
    });

    it('should be cleared when typing in the input', async() => {
      const wrapper = mountConsole();

      await showNoSpeech(wrapper);
      await wrapper.find('textarea').trigger('input');

      expect(speechBanner(wrapper).exists()).toBe(false);
    });

    it('should be cleared when a message is sent from outside the console', async() => {
      const wrapper = mountConsole();

      await showNoSpeech(wrapper);
      // sendMessage clears it through the console ref shared by useInputComposable
      mockSetConsoleRef.mock.lastCall[0].clearWarnings();
      await nextTick();

      expect(speechBanner(wrapper).exists()).toBe(false);
    });

    it('should be cleared when pressing the microphone again', async() => {
      const wrapper = mountConsole();

      await showNoSpeech(wrapper);
      await click(wrapper);

      expect(speechBanner(wrapper).exists()).toBe(false);
    });
  });

  it('should disable the microphone button and stop listening while a response is pending', async() => {
    const wrapper = mountConsole();

    await click(wrapper);

    const recognition = FakeSpeechRecognition.instances[0];

    await wrapper.setProps({ pendingResponse: { id: 'pending' } } as any);

    expect(recognition.stop).toHaveBeenCalled();
    expect(speechButton(wrapper).attributes('disabled')).toBe('true');
    expect(speechButton(wrapper).attributes('aria-pressed')).toBe('false');
  });

  it('should disable the microphone button when the console is disabled', () => {
    const wrapper = mountConsole({ disabled: true });

    expect(speechButton(wrapper).attributes('disabled')).toBe('true');
  });

  it('should stop the recognition when the console is unmounted', async() => {
    const wrapper = mountConsole();

    await click(wrapper);

    const recognition = FakeSpeechRecognition.instances[0];

    wrapper.unmount();

    expect(recognition.abort).toHaveBeenCalled();
  });
});

describe('Console.vue - add context', () => {
  const addContext = (wrapper: ReturnType<typeof shallowMount>) => wrapper.findComponent({ name: 'AddContext' });
  const hint = (wrapper: ReturnType<typeof shallowMount>) => wrapper.find('[data-testid="rancher-ai-ui-chat-console-snapshot-hint"]');

  const fileInput = (wrapper: ReturnType<typeof shallowMount>) => wrapper.find('[data-testid="rancher-ai-ui-chat-console-add-context-file-input"]');
  const uploadError = (wrapper: ReturnType<typeof shallowMount>) => wrapper.find('[data-testid="rancher-ai-ui-chat-console-add-context-error"]');
  const optionIds = (wrapper: ReturnType<typeof shallowMount>) => (addContext(wrapper).props('options') as { id: string }[]).map((o) => o.id);

  beforeEach(() => {
    mockIsSelecting.value = false;
    mockStartSelection.mockClear();
    mockClipboardText.value = '';
    mockUploadError.value = null;
    mockRefreshClipboard.mockClear();
    mockAddFile.mockReset();
    mockAddClipboard.mockReset();
  });

  it('should hide the clipboard option when the clipboard is empty', () => {
    const wrapper = shallowMount(Console, { global });

    expect(optionIds(wrapper)).not.toContain('clipboard');
  });

  it('should show the clipboard option when the clipboard is not empty', async() => {
    const wrapper = shallowMount(Console, { global });

    mockClipboardText.value = 'kubectl get pods';
    await nextTick();

    expect(addContext(wrapper).props('options')).toContainEqual({
      id:    'clipboard',
      label: 'ai.console.addContext.clipboard',
      icon:  'icon-copy'
    });
  });

  it('should check the clipboard content when the add context menu is opened', () => {
    const wrapper = shallowMount(Console, { global });

    addContext(wrapper).vm.$emit('open');

    expect(mockRefreshClipboard).toHaveBeenCalledTimes(1);
  });

  it('should open the file picker when the upload file option is selected', () => {
    const wrapper = shallowMount(Console, { global });
    const click = jest.spyOn(fileInput(wrapper).element as HTMLInputElement, 'click').mockImplementation(() => {});

    addContext(wrapper).vm.$emit('select', 'file');

    expect(click).toHaveBeenCalledTimes(1);
    expect(mockStartSelection).not.toHaveBeenCalled();
  });

  it('should add the selected file as context', async() => {
    const wrapper = shallowMount(Console, { global });
    const file = new File(['apiVersion: v1'], 'pod.yaml', { type: 'text/yaml' });

    Object.defineProperty(fileInput(wrapper).element, 'files', { value: [file] });
    await fileInput(wrapper).trigger('change');

    expect(mockAddFile).toHaveBeenCalledWith(file);
  });

  it('should not add any context when the file picker is cancelled', async() => {
    const wrapper = shallowMount(Console, { global });

    Object.defineProperty(fileInput(wrapper).element, 'files', { value: [] });
    await fileInput(wrapper).trigger('change');

    expect(mockAddFile).toHaveBeenCalledWith(undefined);
  });

  it('should add the clipboard content as context when the clipboard option is selected', () => {
    mockClipboardText.value = 'kubectl get pods';

    const wrapper = shallowMount(Console, { global });

    addContext(wrapper).vm.$emit('select', 'clipboard');

    expect(mockAddClipboard).toHaveBeenCalledTimes(1);
  });

  it('should show an error when the content cannot be added as context', async() => {
    const wrapper = shallowMount(Console, { global });

    expect(uploadError(wrapper).exists()).toBe(false);

    mockUploadError.value = 'tooLarge';
    await nextTick();

    expect(uploadError(wrapper).exists()).toBe(true);
    expect(uploadError(wrapper).attributes('label')).toBe('ai.upload.errors.tooLarge');
  });

  it('should disable the file input when the console is disabled', () => {
    const wrapper = shallowMount(Console, {
      props: { disabled: true },
      global
    });

    expect(fileInput(wrapper).attributes('disabled')).toBeDefined();
  });

  it('should render the add context control on the left-hand side of the prompt with the snapshot and upload file options', () => {
    const wrapper = shallowMount(Console, { global });
    const manualContextActions = wrapper.find('[data-testid="rancher-ai-ui-chat-console-manual-context-actions"]');

    expect(manualContextActions.exists()).toBe(true);
    expect(manualContextActions.element).toBe(wrapper.find('.chat-input-options').element.firstElementChild);
    expect(addContext(wrapper).props('options')).toStrictEqual([
      {
        id:    'snapshot',
        label: 'ai.console.addContext.snapshot',
        icon:  'icon-snapshot'
      },
      {
        id:    'file',
        label: 'ai.console.addContext.uploadFile',
        icon:  'icon-upload'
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
