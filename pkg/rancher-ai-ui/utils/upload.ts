import { escapeHtml } from '@shell/utils/string';
import { Context, ContextTag, FileContextValue } from '../types';

// Uploaded content is sent to the AI agent as is: keep it small enough for the prompt
export const MAX_UPLOAD_CONTEXT_SIZE = 100 * 1024;

const MAX_PREVIEW_LENGTH = 500;

// Tags of the context attached to a single message only, removed once the message is sent
const SINGLE_MESSAGE_CONTEXT_TAGS: string[] = [ContextTag.SNAPSHOT, ContextTag.FILE, ContextTag.CLIPBOARD];

/**
 * Returns the tag without the index suffix added by `uniqueContextTag`, e.g. 'file-2' -> 'file'.
 */
export function baseContextTag(tag: string): string {
  return tag.replace(/-\d+$/, '');
}

/**
 * Returns a tag not used by the given context: `base`, `base-2`, `base-3`, ...
 * Context is sent to the AI agent as a map keyed by tag, so every upload needs its own tag.
 */
export function uniqueContextTag(base: string, context: Context[] = []): string {
  const used = new Set(context.map((c) => c.tag));
  let tag = base;

  for (let i = 2; used.has(tag); i++) {
    tag = `${ base }-${ i }`;
  }

  return tag;
}

export function isSingleMessageContext(context: Context): boolean {
  return SINGLE_MESSAGE_CONTEXT_TAGS.includes(baseContextTag(context.tag || ''));
}

/**
 * Text read from a binary file (images, archives, ...) contains NUL characters.
 */
export function isBinaryContent(content: string): boolean {
  return content.includes('\u0000');
}

export function contentPreview(content: string): string {
  const preview = content.length > MAX_PREVIEW_LENGTH ? `${ content.substring(0, MAX_PREVIEW_LENGTH) }...` : content;

  return escapeHtml(preview).replace(/\n/g, '<br>');
}

export function buildFileContext(tag: string, value: FileContextValue): Context {
  return {
    tag,
    value,
    valueLabel:  value.name,
    description: contentPreview(value.content),
    icon:        'icon-upload',
  };
}

export function buildClipboardContext(tag: string, label: string, content: string): Context {
  return {
    tag,
    value:       content,
    valueLabel:  label,
    description: contentPreview(content),
    icon:        'icon-copy',
  };
}

export function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error || new Error(`Could not read ${ file.name }`));
    reader.readAsText(file);
  });
}
