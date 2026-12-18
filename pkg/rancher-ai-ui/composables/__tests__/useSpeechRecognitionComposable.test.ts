import {
  describe, it, expect, beforeEach, afterEach, jest
} from '@jest/globals';
import { defineComponent } from 'vue';
import { mount } from '@vue/test-utils';
import { useSpeechRecognitionComposable, toSpeechLanguage } from '../useSpeechRecognitionComposable';

class FakeSpeechRecognition {
  static instances: FakeSpeechRecognition[] = [];

  lang = '';
  continuous = true;
  interimResults = false;
  onresult: any = null;
  onerror: any = null;
  onend: any = null;
  start = jest.fn();
  stop = jest.fn();
  abort = jest.fn();

  constructor() {
    FakeSpeechRecognition.instances.push(this);
  }

  emitResult(transcripts: string | string[], isFinal = true) {
    const results = ([] as string[]).concat(transcripts).map((transcript) => {
      const result: any = [{ transcript }];

      result.isFinal = isFinal;

      return result;
    });

    this.onresult?.({
      resultIndex: 0,
      results
    });
  }
}

function mountComposable(onTranscript = jest.fn(), getLanguage?: () => string) {
  let composable: ReturnType<typeof useSpeechRecognitionComposable>;

  const wrapper = mount(defineComponent({
    setup() {
      composable = useSpeechRecognitionComposable({
        onTranscript,
        getLanguage
      });

      return {};
    },
    template: '<div />'
  }));

  return {
    wrapper,
    composable: composable!,
    onTranscript
  };
}

describe('useSpeechRecognitionComposable', () => {
  beforeEach(() => {
    FakeSpeechRecognition.instances = [];
    (window as any).SpeechRecognition = FakeSpeechRecognition;
  });

  afterEach(() => {
    delete (window as any).SpeechRecognition;
    delete (window as any).webkitSpeechRecognition;
  });

  it('should not be supported when the Web Speech API is missing', () => {
    delete (window as any).SpeechRecognition;

    const { composable } = mountComposable();

    expect(composable.isSupported.value).toBe(false);
    composable.start();
    expect(composable.isListening.value).toBe(false);
  });

  it('should support the webkit prefixed API', () => {
    delete (window as any).SpeechRecognition;
    (window as any).webkitSpeechRecognition = FakeSpeechRecognition;

    const { composable } = mountComposable();

    expect(composable.isSupported.value).toBe(true);
  });

  it('should start and stop listening when toggled', () => {
    const { composable } = mountComposable(jest.fn(), () => 'it-IT');

    composable.toggle();

    const recognition = FakeSpeechRecognition.instances[0];

    expect(composable.isListening.value).toBe(true);
    expect(recognition.start).toHaveBeenCalled();
    expect(recognition.lang).toBe('it-IT');
    expect(recognition.interimResults).toBe(true);
    expect(recognition.continuous).toBe(false);

    composable.toggle();

    expect(composable.isListening.value).toBe(false);
    expect(recognition.stop).toHaveBeenCalled();
  });

  it('should emit the interim words as soon as they are spoken', () => {
    const { composable, onTranscript } = mountComposable();

    composable.start();

    const recognition = FakeSpeechRecognition.instances[0];

    recognition.emitResult('show', false);
    recognition.emitResult(['show me', ' the'], false);

    expect(onTranscript).toHaveBeenNthCalledWith(1, 'show', false);
    expect(onTranscript).toHaveBeenNthCalledWith(2, 'show me the', false);
    expect(composable.isListening.value).toBe(true);
    expect(recognition.stop).not.toHaveBeenCalled();
  });

  it('should turn off the recognition at the final word', () => {
    const { composable, onTranscript } = mountComposable();

    composable.start();

    const recognition = FakeSpeechRecognition.instances[0];

    recognition.emitResult(' show me the pods ');

    expect(onTranscript).toHaveBeenCalledWith('show me the pods', true);
    expect(recognition.stop).toHaveBeenCalled();
    expect(composable.isListening.value).toBe(false);
  });

  it('should ignore the results of a previous recognition once a new one is started', () => {
    const { composable, onTranscript } = mountComposable();

    composable.start();
    composable.stop();

    const previous = FakeSpeechRecognition.instances[0];

    composable.start();

    expect(previous.abort).toHaveBeenCalled();
    expect(previous.onresult).toBeNull();
    expect(onTranscript).not.toHaveBeenCalled();
    expect(composable.isListening.value).toBe(true);
  });

  it('should reset the listening state when the recognition ends', () => {
    const { composable } = mountComposable();

    composable.start();
    FakeSpeechRecognition.instances[0].onend();

    expect(composable.isListening.value).toBe(false);
  });

  it.each([
    ['not-allowed', 'notAllowed'],
    ['service-not-allowed', 'notAllowed'],
    ['no-speech', 'noSpeech'],
    ['network', 'network'],
    ['audio-capture', 'audioCapture'],
    ['unknown', 'generic'],
  ])('should map the "%s" error and reset the listening state', (code, key) => {
    const { composable } = mountComposable();

    composable.start();
    FakeSpeechRecognition.instances[0].onerror({ error: code });

    expect(composable.isListening.value).toBe(false);
    expect(composable.error.value).toBe(key);

    composable.clearError();
    expect(composable.error.value).toBeNull();
  });

  it('should ignore the aborted error', () => {
    const { composable } = mountComposable();

    composable.start();
    FakeSpeechRecognition.instances[0].onerror({ error: 'aborted' });

    expect(composable.error.value).toBeNull();
    expect(composable.isListening.value).toBe(false);
  });

  it('should handle exceptions thrown when starting', () => {
    const { composable } = mountComposable();

    (window as any).SpeechRecognition = class {
      start() {
        throw new Error('already started');
      }
    };

    expect(() => composable.start()).not.toThrow();
    expect(composable.isListening.value).toBe(false);
    expect(composable.error.value).toBe('generic');
  });

  it('should abort the recognition when the component is unmounted', () => {
    const { wrapper, composable, onTranscript } = mountComposable();

    composable.start();

    const recognition = FakeSpeechRecognition.instances[0];

    wrapper.unmount();

    expect(recognition.abort).toHaveBeenCalled();
    expect(recognition.onresult).toBeNull();
    expect(onTranscript).not.toHaveBeenCalled();
  });
});

describe('toSpeechLanguage', () => {
  it.each([
    ['en-us', 'en-US'],
    ['zh-hans', 'zh-hans'],
    ['de', 'de'],
  ])('should convert the "%s" locale to "%s"', (locale, expected) => {
    expect(toSpeechLanguage(locale)).toBe(expected);
  });

  it.each([null, undefined, '', 'none'])('should fall back to the browser language for "%s"', (locale) => {
    expect(toSpeechLanguage(locale)).toBe(navigator.language || 'en-US');
  });
});
