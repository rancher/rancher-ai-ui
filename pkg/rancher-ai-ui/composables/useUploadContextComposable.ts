import { ref } from 'vue';
import { useStore } from 'vuex';
import { PRODUCT_NAME } from '../product';
import { Context, ContextTag } from '../types';
import {
  MAX_UPLOAD_CONTEXT_SIZE,
  buildClipboardContext,
  buildFileContext,
  isBinaryContent,
  readFileText,
  uniqueContextTag,
} from '../utils/upload';
import { warn } from '../utils/log';

export type UploadContextError = 'tooLarge' | 'binary' | 'empty' | 'read' | 'clipboard';

/**
 * Composable for adding the content of a file or of the clipboard to the chat context.
 * Every file is added as a new context tag; there is only one clipboard tag, overwritten by every paste.
 */
export function useUploadContextComposable() {
  const store = useStore();

  // Text currently in the clipboard, refreshed by `refreshClipboard`
  const clipboardText = ref('');
  const error = ref<UploadContextError | null>(null);

  function clearError() {
    error.value = null;
  }

  function transientContext(): Context[] {
    return store.getters[`${ PRODUCT_NAME }/context/transient`] || [];
  }

  function validate(content: string, size = content.length): boolean {
    if (!content.trim()) {
      error.value = 'empty';
    } else if (size > MAX_UPLOAD_CONTEXT_SIZE) {
      error.value = 'tooLarge';
    } else if (isBinaryContent(content)) {
      error.value = 'binary';
    } else {
      return true;
    }

    return false;
  }

  /**
   * Reads the clipboard text, `null` when it can't be read (API not available, permission denied, ...).
   */
  async function readClipboard(): Promise<string | null> {
    if (!navigator?.clipboard?.readText) {
      return null;
    }

    try {
      return (await navigator.clipboard.readText()) || '';
    } catch (e) {
      // Permission denied or document not focused
      warn('Unable to read the clipboard', e);

      return null;
    }
  }

  function pastableText(content: string | null): string {
    return content?.trim() ? content : '';
  }

  let clipboardCheck = 0;

  /**
   * Checks the clipboard content before showing the option to add it as context:
   * `clipboardText` is set only when the clipboard has some text to paste.
   */
  async function refreshClipboard() {
    const check = ++clipboardCheck;

    // Don't show the result of a previous check while checking
    clipboardText.value = '';

    const content = await readClipboard();

    // Ignore the result of an older check
    if (check === clipboardCheck) {
      clipboardText.value = pastableText(content);
    }
  }

  async function addFile(file?: File | null) {
    clearError();

    if (!file) {
      return;
    }

    if (file.size > MAX_UPLOAD_CONTEXT_SIZE) {
      error.value = 'tooLarge';

      return;
    }

    let content: string;

    try {
      content = await readFileText(file);
    } catch (e) {
      warn('Unable to read the file', e);
      error.value = 'read';

      return;
    }

    if (!validate(content, file.size)) {
      return;
    }

    const tag = uniqueContextTag(ContextTag.FILE, transientContext());

    store.commit(`${ PRODUCT_NAME }/context/add`, buildFileContext(tag, {
      name: file.name,
      type: file.type,
      size: file.size,
      content,
    }));
  }

  async function addClipboard() {
    clearError();

    // Read again: the clipboard could have changed since the menu was opened
    const read = await readClipboard();

    if (read !== null) {
      // Keep the option in sync with the clipboard content
      clipboardText.value = pastableText(read);
    }

    // Fall back to the checked content only when the clipboard can't be read anymore
    const content = read ?? clipboardText.value;

    if (!content) {
      error.value = read === null ? 'clipboard' : 'empty';

      return;
    }

    if (!validate(content)) {
      return;
    }

    const t = store.getters['i18n/t'];

    // Only one clipboard tag is allowed: the new clipboard content replaces the previous one
    store.commit(`${ PRODUCT_NAME }/context/remove`, ContextTag.CLIPBOARD);
    store.commit(`${ PRODUCT_NAME }/context/add`, buildClipboardContext(ContextTag.CLIPBOARD, t('ai.upload.clipboard.label'), content));
  }

  return {
    clipboardText,
    error,
    clearError,
    refreshClipboard,
    addFile,
    addClipboard,
  };
}
