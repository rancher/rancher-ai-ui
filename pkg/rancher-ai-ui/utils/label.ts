import { startCase } from 'lodash';
// @ts-expect-error FIXME: no type declarations for js-yaml
import * as jsyaml from 'js-yaml';
import { ConfirmationActionType, FormattedMessage, Message, Translate } from '../types';

/**
 * Converts a URL to a label by extracting and formatting the last path segment
 *
 * @param url - The URL to format
 * @returns A formatted label extracted from the URL's last path segment
 *
 * @example
 *   https://example.com/my-link-name -> "My Link Name"
 *   https://example.com/api-reference/ -> "Api Reference"
 */
export function toLinkLabel(url: string): string {
  // Remove trailing slash if present
  const cleanUrl = url?.endsWith('/') ? url.slice(0, -1) : url;

  // Extract the last chunk of the URL path for label and normalize it
  const chunks = cleanUrl?.split('/') || [];
  const lastChunk = chunks[chunks.length - 1] || '';
  const label = startCase(lastChunk);

  return label || 'Link';
}

/**
 * Extracts the copyable text content from a FormattedMessage.
 * Used by both per-message copy and the global shortcut.
 */
export function extractMessageText(message: FormattedMessage): string {
  if (!message.summaryContent && !message.messageContent && !message.thinkingContent && !message.formattedMessageContent) {
    return '';
  }

  let text = '';

  if (message.showThinking && message.thinkingContent) {
    text += `${ message.thinkingContent }\n`;
  }

  if (message.summaryContent) {
    text += message.summaryContent;

    if (message.messageContent) {
      text += `\n${ message.messageContent || '' }`;
    }
  } else {
    // formattedMessageContent will contain error messages if any
    text += (message.messageContent || message.formattedMessageContent || '');
  }

  return text.trim();
}

/**
 * Extracts the plain text of the external (custom agent / MCP) tool calls of a message confirmation,
 * matching what the Confirmation component shows: tool name, args (YAML) and warning detail.
 */
export function extractExternalToolsText(message: Message, t: Translate): string {
  const toolLabel = t('ai.confirmation.message.operation.external.tool', {}, true);
  const argsLabel = t('ai.confirmation.message.operation.external.args', {}, true);

  return (message.confirmation?.actions || [])
    .filter((action) => action?.type === ConfirmationActionType.External && action.tool?.name && action.tool?.args !== undefined)
    .map((action) => {
      const { name, args } = action.tool!;
      let argsStr: string;

      try {
        argsStr = typeof args === 'string' ? args : jsyaml.dump(args, { lineWidth: -1 });
      } catch {
        argsStr = String(args);
      }

      const lines = [`${ toolLabel }: ${ name }`, `${ argsLabel }:`, argsStr.trim(), action.detail?.trim()];

      return lines.filter((line) => !!line).join('\n');
    })
    .join('\n\n');
}

/**
 * Builds the text copied to the clipboard for a message: the message text (optionally cleaned)
 * followed by the external tool calls of its confirmation, if any.
 */
// eslint-disable-next-line no-unused-vars
export function extractMessageCopyText(message: FormattedMessage, t: Translate, cleanText?: (text: string) => string): string {
  let text = extractMessageText(message);

  if (text && cleanText) {
    text = cleanText(text);
  }

  // Tool text is appended after cleaning so args such as '<none>' are not stripped as tags
  return [text, extractExternalToolsText(message, t)].filter((part) => !!part).join('\n\n');
}
