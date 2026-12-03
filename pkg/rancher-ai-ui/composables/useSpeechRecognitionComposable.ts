import { computed, onBeforeUnmount, ref } from 'vue';
import {
  SpeechRecognitionConstructor,
  SpeechRecognitionErrorCode,
  SpeechRecognitionErrorEventLike,
  SpeechRecognitionEventLike,
  SpeechRecognitionLike,
  SpeechRecognitionOptions
} from '../types';

export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const w = window as any;

  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

/**
 * Converts a Rancher UI locale (e.g. 'en-us', 'zh-hans') to a BCP 47 language tag usable by the Web Speech API.
 */
export function toSpeechLang(locale?: string | null): string {
  const value = (locale || '').trim();

  if (!value || value === 'none') {
    return (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
  }

  if (value.toLowerCase() === 'zh-hans') {
    return 'zh-CN';
  }

  const [language, region] = value.split(/[-_]/);

  return region ? `${ language.toLowerCase() }-${ region.toUpperCase() }` : language.toLowerCase();
}

function joinText(base: string, addition: string): string {
  const left = base || '';
  const right = (addition || '').trim();

  if (!right) {
    return left;
  }

  if (!left || /\s$/.test(left)) {
    return `${ left }${ right }`;
  }

  return `${ left } ${ right }`;
}

/**
 * Composable to dictate text via the browser Web Speech API.
 * The transcript is appended to the existing text and never sent automatically.
 */
export function useSpeechRecognitionComposable(options: SpeechRecognitionOptions) {
  const RecognitionCtor = getSpeechRecognitionConstructor();
  const isSupported = computed(() => !!RecognitionCtor);
  const isListening = ref(false);
  const error = ref<string | null>(null);
  const isPermissionDenied = computed(() => error.value === SpeechRecognitionErrorCode.NotAllowed || error.value === SpeechRecognitionErrorCode.ServiceNotAllowed);

  let recognition: SpeechRecognitionLike | null = null;
  let baseText = '';
  let finalTranscript = '';

  function detach(instance: SpeechRecognitionLike | null) {
    if (instance) {
      instance.onresult = null;
      instance.onerror = null;
      instance.onend = null;
    }
  }

  function onResult(event: SpeechRecognitionEventLike) {
    let interimTranscript = '';

    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const transcript = result?.[0]?.transcript || '';

      if (result?.isFinal) {
        finalTranscript = joinText(finalTranscript, transcript);
      } else {
        interimTranscript = joinText(interimTranscript, transcript);
      }
    }

    options.onTranscript(joinText(baseText, joinText(finalTranscript, interimTranscript)));
  }

  function onError(event: SpeechRecognitionErrorEventLike) {
    // 'aborted' is raised when we cancel the recognition ourselves
    if (event?.error && event.error !== SpeechRecognitionErrorCode.Aborted) {
      error.value = event.error;
    }
    isListening.value = false;
  }

  function onEnd(instance: SpeechRecognitionLike) {
    detach(instance);

    if (recognition === instance) {
      recognition = null;
      isListening.value = false;
    }
  }

  function start() {
    if (!RecognitionCtor || isListening.value) {
      return;
    }

    // A previously stopped recognition may still be delivering results
    abort();

    error.value = null;
    baseText = options.getText() || '';
    finalTranscript = '';

    try {
      const instance = new RecognitionCtor();

      instance.lang = options.getLang?.() || toSpeechLang();
      instance.continuous = true;
      instance.interimResults = true;
      instance.maxAlternatives = 1;
      instance.onresult = onResult;
      instance.onerror = onError;
      instance.onend = () => onEnd(instance);

      recognition = instance;
      instance.start();
      isListening.value = true;
    } catch {
      detach(recognition);
      recognition = null;
      isListening.value = false;
      error.value = SpeechRecognitionErrorCode.StartFailed;
    }
  }

  /**
   * Stops listening; results already captured are still written to the input.
   */
  function stop() {
    const instance = recognition;

    isListening.value = false;

    if (!instance) {
      return;
    }

    try {
      instance.stop();
    } catch {
      onEnd(instance);
    }
  }

  /**
   * Stops listening and discards any pending result.
   */
  function abort() {
    const instance = recognition;

    detach(instance);
    recognition = null;
    isListening.value = false;

    try {
      instance?.abort();
    } catch {}
  }

  function toggle() {
    if (isListening.value) {
      stop();
    } else {
      start();
    }
  }

  function clearError() {
    error.value = null;
  }

  onBeforeUnmount(abort);

  return {
    isSupported,
    isListening,
    isPermissionDenied,
    error,
    start,
    stop,
    abort,
    toggle,
    clearError,
  };
}
