import { Context, Tag } from '../types';
import {
  formatChatErrorMessage,
  formatChatMetadata,
  formatErrorMessage,
  formatWSInputMessage,
} from './format';
import { YamlAutofillMode } from './yaml-autofill';

export interface FormFieldDescriptor {
  id: string;
  label: string;
  type: string;
  value: string;
  placeholder?: string;
  required?: boolean;
  invalid?: boolean;
  section?: string;
}

export interface FormFieldUpdate {
  id: string;
  value: string;
  reason?: string;
}

const IGNORED_TAG_PAIRS: [Tag, Tag][] = [
  [Tag.AgentMetadataStart, Tag.AgentMetadataEnd],
  [Tag.ProcessingSubagentInitStart, Tag.ProcessingSubagentInitEnd],
  [Tag.ProcessingSubagentCompleteStart, Tag.ProcessingSubagentCompleteEnd],
  [Tag.ToolsStart, Tag.ToolsEnd],
  [Tag.McpResultStart, Tag.McpResultEnd],
  [Tag.ConfirmationStart, Tag.ConfirmationEnd],
  [Tag.DocLinkStart, Tag.DocLinkEnd],
  [Tag.AuthenticationRequestStart, Tag.AuthenticationRequestEnd],
  [Tag.TokenRefreshRequestStart, Tag.TokenRefreshRequestEnd],
  [Tag.PlanningStart, Tag.PlanningEnd],
  [Tag.StopStart, Tag.StopEnd],
];

function isIgnoredControlChunk(data: string): boolean {
  if (data === Tag.ProcessingTools) {
    return true;
  }

  return IGNORED_TAG_PAIRS.some(([start, end]) => data.startsWith(start) && data.endsWith(end));
}

function parseUpdatesArray(candidate: string): FormFieldUpdate[] | null {
  try {
    const parsed = JSON.parse(candidate);

    if (!Array.isArray(parsed)) {
      return null;
    }

    return parsed
      .filter((item) => item && typeof item.id === 'string' && item.id.trim() && item.value !== undefined && item.value !== null)
      .map((item) => ({
        id:     item.id.trim(),
        value:  String(item.value),
        reason: typeof item.reason === 'string' && item.reason.trim() ? item.reason.trim() : undefined,
      }));
  } catch {
    return null;
  }
}

/**
 * Extracts form field updates from Liz's JSON response (fenced ```json block or raw JSON array).
 */
export function extractFormUpdatesFromResponse(raw: string): FormFieldUpdate[] {
  const trimmed = (raw || '').trim();

  if (!trimmed) {
    return [];
  }

  const fencedMatches = [...trimmed.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/gi)];

  for (let i = fencedMatches.length - 1; i >= 0; i--) {
    const updates = parseUpdatesArray(fencedMatches[i][1].trim());

    if (updates !== null) {
      return updates;
    }
  }

  return parseUpdatesArray(trimmed) || [];
}

export interface BuildFormAutofillPromptArgs {
  pageTitle: string;
  fields: FormFieldDescriptor[];
  mode: YamlAutofillMode;
  isCreate: boolean;
  status?: string;
}

/**
 * Builds a prompt asking Liz to fill or fix a Rancher resource form and return ONLY a JSON array of field updates.
 */
export function buildFormAutofillPrompt(args: BuildFormAutofillPromptArgs): string {
  const {
    pageTitle,
    fields,
    mode,
    isCreate,
    status = '',
  } = args;

  const fieldsJson = JSON.stringify(fields, null, 2);

  if (!isCreate) {
    return [
      `You are ${ mode === 'fix' ? 'fixing' : 'updating' } an existing Rancher resource form (${ pageTitle || 'Edit Resource' }).`,
      status ? `The resource currently has status/error: ${ status }.` : '',
      'Rules:',
      '- Do NOT call any tools to inspect, patch, update, create, or modify resources in the cluster.',
      '- Carefully inspect EVERY SINGLE field in the list below — do NOT stop after finding the first error!',
      '- Fix ALL invalid, broken, malformed, or missing required fields in ONE single response (e.g. invalid container image -> nginx:alpine, invalid/non-numeric port -> 80, invalid DNS name, fields marked "invalid": true, etc.) while keeping valid existing values untouched.',
      '- Only omit fields that are already valid and do not need changes.',
      '- Do NOT write any explanation, headings, or prose outside the JSON block.',
      '- Your ENTIRE response MUST be a single ```json code block containing ALL required updates in one array: [{"id": "<field id>", "value": "<new value>", "reason": "<short reason for the change>"}].',
      '',
      'Current form fields:',
      '```json',
      fieldsJson,
      '```',
    ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === '')).join('\n');
  }

  return [
    `You are helping a user fill a Rancher resource creation form (${ pageTitle || 'Create Resource' }).`,
    'Inspect ALL fields below and fill EVERY empty required field and fix ANY invalid field in ONE single response so the user can click Create immediately without errors.',
    'Rules:',
    '- Do NOT call any tools.',
    '- Keep any valid non-empty values the user already entered, but fix any invalid values (including fields marked "invalid": true).',
    '- Use valid lowercase DNS-1123 names (e.g. "nginx-example") for Name fields, real pullable public images (e.g. "nginx:alpine") for Container Image fields, and valid numeric ports (e.g. "80") for Port fields.',
    '- Only include fields that should be filled or fixed (do not fill optional advanced fields like Command/Arguments unless they are invalid).',
    '- Do NOT write any explanation, headings, or prose outside the JSON block.',
    '- Your ENTIRE response MUST be a single ```json code block containing ALL updates in one array: [{"id": "<field id>", "value": "<new value>", "reason": "<short reason>"}].',
    '',
    'Form fields:',
    '```json',
    fieldsJson,
    '```',
  ].join('\n');
}

export interface FormAutofillRequestArgs {
  prompt: string;
  context?: Context[];
  wsUrl: string;
  deleteChatUrl?: (chatId: string) => string; // eslint-disable-line no-unused-vars
}

/**
 * Sends a standalone, ephemeral WebSocket request to Liz and resolves with the extracted form field updates.
 */
export function requestFormAutofill(args: FormAutofillRequestArgs): Promise<FormFieldUpdate[]> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(args.wsUrl);
    let chatId: string | null = null;
    let inMessage = false;
    let inThinking = false;
    let content = '';
    let settled = false;

    const cleanup = () => {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }

      if (chatId && args.deleteChatUrl) {
        fetch(args.deleteChatUrl(chatId), { method: 'DELETE' }).catch(() => {});
      }
    };

    const finish = (err?: Error) => {
      if (settled) {
        return;
      }

      settled = true;
      cleanup();

      if (err) {
        reject(err);
      } else {
        resolve(extractFormUpdatesFromResponse(content));
      }
    };

    ws.onopen = () => {
      ws.send(formatWSInputMessage({
        prompt:  args.prompt,
        context: args.context || [],
      }));
    };

    ws.onmessage = (event: MessageEvent) => {
      const data = typeof event.data === 'string' ? event.data : '';

      if (!data) {
        return;
      }

      if (data.startsWith(Tag.ChatMetadataStart) && data.endsWith(Tag.ChatMetadataEnd)) {
        const metadata = formatChatMetadata(data);

        if (metadata?.chatId) {
          chatId = metadata.chatId;
        }

        return;
      }

      if (data.startsWith(Tag.ChatErrorStart) && data.endsWith(Tag.ChatErrorEnd)) {
        const chatErr = formatChatErrorMessage(data);

        finish(new Error(chatErr.message || 'AI request failed.'));

        return;
      }

      if (data === Tag.MessageStart) {
        inMessage = true;

        return;
      }

      if (data === Tag.MessageEnd) {
        inMessage = false;
        finish();

        return;
      }

      if (data === Tag.ThinkingStart) {
        inThinking = true;

        return;
      }

      if (data === Tag.ThinkingEnd) {
        inThinking = false;

        return;
      }

      if (data.startsWith(Tag.ErrorStart) && data.endsWith(Tag.ErrorEnd)) {
        const err = formatErrorMessage(data);

        finish(new Error(err.message || 'AI request failed.'));

        return;
      }

      if (!inMessage || inThinking || isIgnoredControlChunk(data)) {
        return;
      }

      if (!content && data.trim() === '') {
        return;
      }

      content += data;
    };

    ws.onerror = () => {
      finish(new Error('Unable to connect to Liz AI.'));
    };

    ws.onclose = () => {
      if (!settled) {
        finish(content ? undefined : new Error('Connection closed before receiving form updates.'));
      }
    };
  });
}
