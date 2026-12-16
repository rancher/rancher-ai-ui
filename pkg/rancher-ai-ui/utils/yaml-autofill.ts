import jsyaml from 'js-yaml';
import { Context, Tag } from '../types';
import {
  formatChatErrorMessage,
  formatChatMetadata,
  formatErrorMessage,
  formatWSInputMessage,
} from './format';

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

function isValidYamlManifest(candidate: string): boolean {
  if (!candidate.trim()) {
    return false;
  }

  try {
    const parsed = jsyaml.load(candidate);

    return !!parsed && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

export interface YamlChangeReason {
  match: string;
  reason: string;
}

export interface YamlAutofillResult {
  yaml: string;
  reasons: YamlChangeReason[];
}

/**
 * Extracts optional per-change reasons from a trailing ```json block in Liz's response.
 */
export function extractChangeReasons(raw: string): YamlChangeReason[] {
  const trimmed = (raw || '').trim();

  if (!trimmed) {
    return [];
  }

  const jsonMatches = [...trimmed.matchAll(/```json\s*\n([\s\S]*?)```/gi)];

  for (let i = jsonMatches.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(jsonMatches[i][1].trim());

      if (Array.isArray(parsed)) {
        return parsed
          .filter((item) => item && typeof item.reason === 'string' && item.reason.trim())
          .map((item) => ({
            match:  typeof item.match === 'string' ? item.match.trim() : '',
            reason: item.reason.trim(),
          }));
      }
    } catch {
      // Ignore malformed JSON blocks
    }
  }

  return [];
}

/**
 * Finds the best matching explanation for a highlighted YAML line.
 */
export function resolveLineReason(
  lineText: string,
  reasons: YamlChangeReason[],
  fallbackReason: string
): string {
  const normalizedLine = (lineText || '').trim().toLowerCase();

  if (normalizedLine && reasons.length) {
    const exact = reasons.find((r) => r.match && normalizedLine.includes(r.match.toLowerCase()));

    if (exact) {
      return exact.reason;
    }

    // Fall back to matching on the YAML key (before ':')
    const keyMatch = normalizedLine.match(/^-?\s*([a-z0-9_.-]+)\s*:/i);

    if (keyMatch) {
      const key = `${ keyMatch[1].toLowerCase() }:`;
      const byKey = reasons.find((r) => r.match.toLowerCase().includes(key));

      if (byKey) {
        return byKey.reason;
      }
    }
  }

  if (reasons.length === 1) {
    return reasons[0].reason;
  }

  return fallbackReason;
}

/**
 * Extracts valid YAML from an LLM response, stripping optional Markdown code fences.
 * Returns an empty string if the response contains only prose instead of a YAML manifest.
 */
export function extractYamlFromResponse(raw: string): string {
  const trimmed = (raw || '').trim();

  if (!trimmed) {
    return '';
  }

  const fencedMatches = [...trimmed.matchAll(/```(?:ya?ml)?\s*\n([\s\S]*?)```/gi)];

  for (let i = fencedMatches.length - 1; i >= 0; i--) {
    const candidate = fencedMatches[i][1].trim();

    if (isValidYamlManifest(candidate)) {
      return candidate;
    }
  }

  return isValidYamlManifest(trimmed) ? trimmed : '';
}

export type YamlAutofillMode = 'fill' | 'fix';

const HEALTHY_STATES = new Set([
  'active',
  'running',
  'succeeded',
  'completed',
  'bound',
  'ready',
  'available',
]);

/**
 * Returns true if the given Kubernetes/Rancher resource state represents a healthy/active resource.
 */
export function isHealthyResourceState(state?: string | null): boolean {
  const normalized = (state || '').trim().toLowerCase();

  return !normalized || HEALTHY_STATES.has(normalized);
}

/**
 * Computes 1-based line numbers in `newYaml` that were added or modified compared to `oldYaml`.
 * Uses LCS line diff so insertions/deletions do not falsely mark shifted unchanged lines.
 */
export function computeChangedLineNumbers(oldYaml: string, newYaml: string): number[] {
  const oldLines = (oldYaml || '').split(/\r?\n/);
  const newLines = (newYaml || '').split(/\r?\n/);
  const m = oldLines.length;
  const n = newLines.length;

  // Guard against quadratic memory on huge manifests
  if (m * n > 2_000_000) {
    const changed: number[] = [];

    for (let j = 0; j < n; j++) {
      if (oldLines[j] !== newLines[j]) {
        changed.push(j + 1);
      }
    }

    return changed;
  }

  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const changed: number[] = [];
  let i = 0;
  let j = 0;

  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i++;
    } else {
      changed.push(j + 1);
      j++;
    }
  }

  while (j < n) {
    changed.push(j + 1);
    j++;
  }

  return changed;
}

/**
 * Builds a prompt instructing Liz to return only a complete, valid Kubernetes YAML manifest.
 */
export function buildYamlAutofillPrompt(
  currentYaml: string,
  options: { mode?: YamlAutofillMode; status?: string; isCreate?: boolean; originalYaml?: string } = {}
): string {
  const trimmed = (currentYaml || '').trim();
  const original = (options.originalYaml || '').trim();
  const mode = options.mode || 'fill';
  const status = (options.status || '').trim();
  const isCreate = options.isCreate ?? (mode !== 'fix');

  if (!isCreate) {
    const baseYaml = original || trimmed;
    const hasEditorDiff = !!original && !!trimmed && original !== trimmed;

    return [
      'You are fixing or updating the YAML manifest of an EXISTING Kubernetes resource in the Rancher YAML editor.',
      status ? `The resource is currently not active and has status/error: ${ status }.` : '',
      'Rules:',
      '- Do NOT call any tools to inspect, patch, update, create, or modify resources in the cluster. The complete live cluster YAML is provided below.',
      '- Use the original cluster YAML below as the baseline so NO existing fields or sections are lost or oversimplified (even if the editor YAML was partially deleted or broken).',
      '- Keep any intentional valid edits from the editor YAML, restore any accidentally deleted/truncated sections from the original cluster YAML, and apply the minimal fix needed for any errors (such as invalid container image names, bad ports/probes, or YAML/spec errors).',
      '- Do NOT write any diagnosis, explanation, headings, or prose outside the code blocks.',
      '- Return a ```yaml code block containing the complete, fixed, valid YAML manifest, followed by a short ```json code block listing each change as [{"match": "<changed YAML line snippet>", "reason": "<short reason for the fix>"}].',
      ...(baseYaml ? ['', 'Original cluster YAML:', '```yaml', baseYaml, '```'] : []),
      ...(hasEditorDiff ? ['', 'Current editor YAML:', '```yaml', trimmed, '```'] : []),
    ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === '')).join('\n');
  }

  if (trimmed) {
    return [
      'You are helping a user create a Kubernetes resource directly in the Rancher YAML editor.',
      'Produce a clean, minimal, working Kubernetes YAML example that can be created and deployed immediately without errors.',
      'Rules:',
      '- Do NOT call any tools to inspect, patch, update, create, or modify resources in the cluster.',
      '- Keep the same apiVersion, kind, and metadata.namespace (if present) from the template below.',
      '- Remove all commented-out template/schema placeholder lines (e.g. "# key: string") and empty or invalid stub fields (such as trailing-hyphen selector labels).',
      '- Provide a valid lowercase DNS-1123 metadata.name and ensure selector.matchLabels and template.metadata.labels match (when applicable).',
      '- If the resource defines containers, use a real, working public image (such as nginx:alpine) with valid ports and configuration.',
      '- Do NOT include server-managed read-only fields (uid, resourceVersion, creationTimestamp, managedFields, generation, status).',
      '- Do NOT write any explanation, headings, or prose. Your ENTIRE response MUST be a single ```yaml code block containing ONLY the complete, valid, working YAML manifest.',
      '',
      '```yaml',
      trimmed,
      '```',
    ].join('\n');
  }

  return [
    'Generate a clean, minimal, working Kubernetes YAML example appropriate for the current Rancher context that can be created and deployed immediately without errors.',
    'Do NOT call any tools. Use valid lowercase DNS-1123 names, matching labels/selectors, and real public images (such as nginx:alpine) when applicable.',
    'Do NOT write any explanation or prose. Your ENTIRE response MUST be a single ```yaml code block containing ONLY the complete, valid YAML manifest.',
  ].join('\n');
}

export interface YamlAutofillRequestArgs {
  prompt: string;
  context?: Context[];
  wsUrl: string;
  deleteChatUrl?: (chatId: string) => string; // eslint-disable-line no-unused-vars
}

/**
 * Sends a standalone, ephemeral WebSocket request to Liz and resolves with the extracted YAML
 * and any per-line change reasons.
 */
export function requestYamlAutofillWithReasons(args: YamlAutofillRequestArgs): Promise<YamlAutofillResult> {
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
        const yaml = extractYamlFromResponse(content);

        if (!yaml) {
          reject(new Error('Empty YAML response from Liz.'));
        } else {
          resolve({
            yaml,
            reasons: extractChangeReasons(content),
          });
        }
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
        finish(content ? undefined : new Error('Connection closed before receiving YAML.'));
      }
    };
  });
}

/**
 * Sends a standalone, ephemeral WebSocket request to Liz and resolves with the extracted YAML.
 * Does not touch the chat panel state and deletes the temporary chat session on completion.
 */
export async function requestYamlAutofill(args: YamlAutofillRequestArgs): Promise<string> {
  const result = await requestYamlAutofillWithReasons(args);

  return result.yaml;
}
