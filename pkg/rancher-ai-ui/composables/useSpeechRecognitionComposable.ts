import { onBeforeUnmount, ref } from 'vue';

export type SpeechRecognitionErrorKey = 'notAllowed' | 'noSpeech' | 'network' | 'audioCapture' | 'generic';

interface SpeechRecognitionOptions {
  /**
   * Called while speaking with the transcript recognized so far (interim words included).
   * The recognition stops by itself once the final transcript (isFinal = true) is delivered.
   */
  onTranscript: (transcript: string, isFinal: boolean) => void; // eslint-disable-line no-unused-vars
  /**
   * Returns the BCP-47 language used for the recognition.
   */
  getLanguage?: () => string;
}

const ERROR_KEYS: Record<string, SpeechRecognitionErrorKey> = {
  'not-allowed':         'notAllowed',
  'service-not-allowed': 'notAllowed',
  'no-speech':           'noSpeech',
  network:               'network',
  'audio-capture':       'audioCapture',
};

function getSpeechRecognitionClass(): any {
  if (typeof window === 'undefined') {
    return null;
  }

  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

/**
 * Converts a Rancher locale (e.g. 'en-us', 'zh-hans') into a BCP-47 tag (e.g. 'en-US').
 */
export function toSpeechLanguage(locale?: string | null): string {
  const fallback = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';

  if (!locale || locale === 'none') {
    return fallback;
  }

  const [lang, region] = locale.split('-');

  if (!lang) {
    return fallback;
  }

  if (!region) {
    return lang.toLowerCase();
  }

  return `${ lang.toLowerCase() }-${ region.length === 2 ? region.toUpperCase() : region }`;
}

/**
 * Composable wrapping the browser Web Speech API (SpeechRecognition) to dictate text.
 */
export function useSpeechRecognitionComposable(options: SpeechRecognitionOptions) {
  const isSupported = ref(!!getSpeechRecognitionClass());
  const isListening = ref(false);
  const error = ref<SpeechRecognitionErrorKey | null>(null);

  let recognition: any = null;
  // Instances that have been started and have not ended yet, including the ones being stopped
  const instances = new Set<any>();

  function release(instance: any) {
    if (instance) {
      instances.delete(instance);
      instance.onresult = null;
      instance.onerror = null;
      instance.onend = null;
    }

    if (recognition === instance) {
      recognition = null;
      isListening.value = false;
    }
  }

  function start() {
    const SpeechRecognitionClass = getSpeechRecognitionClass();

    if (!SpeechRecognitionClass || isListening.value) {
      return;
    }

    error.value = null;

    // Results of a previous recognition still being stopped must not override the new one
    [...instances].forEach((previous) => {
      release(previous);

      try {
        previous.abort();
      } catch {
        // Recognition already stopped
      }
    });

    let instance: any = null;

    try {
      instance = new SpeechRecognitionClass();
      instance.lang = options.getLanguage ? options.getLanguage() : toSpeechLanguage();
      // A single utterance: the recognition ends with the final result
      instance.continuous = false;
      // Show the words as soon as they are spoken
      instance.interimResults = true;

      instance.onresult = (event: any) => {
        if (!instances.has(instance)) {
          return;
        }

        const results = Array.from<any>(event?.results || []);
        const transcript = results
          .map((result) => result?.[0]?.transcript || '')
          .join('')
          .replace(/\s+/g, ' ')
          .trim();
        const isFinal = results.length > 0 && results.every((result) => !!result?.isFinal);

        if (transcript) {
          options.onTranscript(transcript, isFinal);
        }

        // Turn off the recognition at the final word
        if (isFinal && recognition === instance) {
          stop();
        }
      };

      instance.onerror = (event: any) => {
        // 'aborted' is raised when the recognition is stopped programmatically
        if (event?.error !== 'aborted' && recognition === instance) {
          error.value = ERROR_KEYS[event?.error] || 'generic';
        }
        release(instance);
      };

      instance.onend = () => release(instance);

      recognition = instance;
      instances.add(instance);
      instance.start();
      isListening.value = true;
    } catch {
      error.value = 'generic';
      release(instance);
    }
  }

  /**
   * Stops listening: the final result (if any) is still delivered before the recognition ends.
   */
  function stop() {
    const instance = recognition;

    recognition = null;
    isListening.value = false;

    try {
      instance?.stop();
    } catch {
      release(instance);
    }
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

  onBeforeUnmount(() => {
    [...instances].forEach((instance) => {
      release(instance);

      try {
        instance.abort();
      } catch {
        // Recognition already stopped
      }
    });
    recognition = null;
    isListening.value = false;
  });

  return {
    isSupported,
    isListening,
    error,
    start,
    stop,
    toggle,
    clearError,
  };
}
