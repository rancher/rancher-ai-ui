import {
  describe, it, expect, beforeEach, afterEach, jest
} from '@jest/globals';
import { defineComponent } from 'vue';
import { mount } from '@vue/test-utils';
import { useSpeechRecognitionComposable, toSpeechLang } from '../useSpeechRecognitionComposable';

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

  emitResults(results: { transcript: string, isFinal: boolean }[], resultIndex = 0) {
    const list = results.map(({ transcript, isFinal }) => Object.assign([{ transcript }], { isFinal }));

    this.onresult?.({
      resultIndex,
      results: list
    });
  }
}

function setup(initialText = '') {
  let text = initialText;
  const onTranscript = jest.fn((value: string) => {
    text = value;
  });
  let api: ReturnType<typeof useSpeechRecognitionComposable>;

  const wrapper = mount(defineComponent({
    setup() {
      api = useSpeechRecognitionComposable({
        getText: () => text,
        onTranscript,
        getLang: () => 'it-IT',
      });

      return {};
    },
    template: '<div />'
  }));

  return {
    wrapper,
    api:     api!,
    onTranscript,
    getText: () => text
  };
}

describe('useSpeechRecognitionComposable', () => {
  beforeEach(() => {
    FakeRecognition.instances = [];
    (window as any).webkitSpeechRecognition = FakeRecognition;
  });

  afterEach(() => {
    delete (window as any).webkitSpeechRecognition;
    delete (window as any).SpeechRecognition;
  });

  it('should not be supported when the browser has no Web Speech API', () => {
    delete (window as any).webkitSpeechRecognition;

    const { api } = setup();

    expect(api.isSupported.value).toBe(false);
    api.start();
    expect(api.isListening.value).toBe(false);
  });

  it('should start listening with the configured language', () => {
    const { api } = setup();

    api.toggle();

    const recognition = FakeRecognition.instances[0];

    expect(api.isListening.value).toBe(true);
    expect(recognition.start).toHaveBeenCalled();
    expect(recognition.lang).toBe('it-IT');
  });

  it('should append the transcript to the existing text', () => {
    const { api, getText } = setup('Hello');

    api.start();
    FakeRecognition.instances[0].emitResults([{
      transcript: 'show me',
      isFinal:    false
    }]);
    expect(getText()).toBe('Hello show me');

    FakeRecognition.instances[0].emitResults([{
      transcript: 'show me pods',
      isFinal:    true
    }]);
    expect(getText()).toBe('Hello show me pods');
  });

  it('should stop listening when toggled again or when recognition ends', () => {
    const { api } = setup();

    api.toggle();
    api.toggle();
    expect(FakeRecognition.instances[0].stop).toHaveBeenCalled();
    expect(api.isListening.value).toBe(false);

    api.start();
    FakeRecognition.instances[1].onend();
    expect(api.isListening.value).toBe(false);
  });

  it('should stop listening and flag permission denied on not-allowed error', () => {
    const { api } = setup();

    api.start();
    FakeRecognition.instances[0].onerror({ error: 'not-allowed' });

    expect(api.isListening.value).toBe(false);
    expect(api.isPermissionDenied.value).toBe(true);
  });

  it('should discard results after abort', () => {
    const { api, onTranscript } = setup();

    api.start();

    const recognition = FakeRecognition.instances[0];

    api.abort();
    recognition.emitResults([{
      transcript: 'late',
      isFinal:    true
    }]);

    expect(recognition.abort).toHaveBeenCalled();
    expect(onTranscript).not.toHaveBeenCalled();
    expect(api.isListening.value).toBe(false);
  });

  it('should abort recognition on unmount', () => {
    const { api, wrapper } = setup();

    api.start();
    wrapper.unmount();

    expect(FakeRecognition.instances[0].abort).toHaveBeenCalled();
  });
});

describe('toSpeechLang', () => {
  it('should map Rancher locales to BCP 47 tags', () => {
    expect(toSpeechLang('en-us')).toBe('en-US');
    expect(toSpeechLang('zh-hans')).toBe('zh-CN');
    expect(toSpeechLang('none')).toBe(navigator.language || 'en-US');
  });
});
