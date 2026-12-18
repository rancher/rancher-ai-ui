import { Tag } from '../../types';
import {
  buildYamlAutofillPrompt,
  computeChangedLineNumbers,
  extractChangeReasons,
  extractYamlFromResponse,
  isHealthyResourceState,
  requestYamlAutofill,
  resolveLineReason,
} from '../yaml-autofill';

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: MockWebSocket[] = [];

  readyState = MockWebSocket.OPEN;
  url: string;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((_ev: MessageEvent) => void) | null = null; // eslint-disable-line no-unused-vars
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  close = jest.fn(() => {
    this.readyState = MockWebSocket.CLOSED;
  });

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  emitMessage(data: string) {
    this.onmessage?.({ data } as MessageEvent);
  }
}

describe('yaml-autofill utils', () => {
  const originalWebSocket = globalThis.WebSocket;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    MockWebSocket.instances = [];
    (globalThis as any).WebSocket = MockWebSocket;
    (globalThis as any).fetch = jest.fn().mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    (globalThis as any).WebSocket = originalWebSocket;
    (globalThis as any).fetch = originalFetch;
  });

  it('extracts YAML from markdown fenced blocks and raw text, and rejects prose-only replies', () => {
    expect(extractYamlFromResponse('Here you go:\n```yaml\napiVersion: v1\nkind: Pod\n```')).toBe('apiVersion: v1\nkind: Pod');
    expect(extractYamlFromResponse('apiVersion: v1\nkind: Service\n')).toBe('apiVersion: v1\nkind: Service');
    expect(extractYamlFromResponse('I will inspect the pod first.\n## Diagnosis\nThe pod is in ImagePullBackOff.')).toBe('');
  });

  it('builds prompts for create (fill) and unhealthy edit (fix) modes', () => {
    const fillPrompt = buildYamlAutofillPrompt('kind: Deployment');

    expect(fillPrompt).toContain('kind: Deployment');
    expect(fillPrompt).toContain('working Kubernetes YAML example');
    expect(buildYamlAutofillPrompt('')).toContain('working Kubernetes YAML example');

    const fixPrompt = buildYamlAutofillPrompt('kind: Pod', {
      mode:         'fix',
      status:       'ImagePullBackOff',
      isCreate:     false,
      originalYaml: 'apiVersion: v1\nkind: Pod\nspec:\n  containers:\n    - image: assdas',
    });

    expect(fixPrompt).toContain('ImagePullBackOff');
    expect(fixPrompt).toContain('image: assdas');
    expect(fixPrompt).toContain('Original cluster YAML:');
    expect(fixPrompt).toContain('Current editor YAML:');
    expect(fixPrompt).toContain('Do NOT call any tools');
  });

  it('distinguishes healthy resource states from non-active states', () => {
    expect(isHealthyResourceState('Active')).toBe(true);
    expect(isHealthyResourceState('running')).toBe(true);
    expect(isHealthyResourceState('ImagePullBackOff')).toBe(false);
    expect(isHealthyResourceState('CrashLoopBackOff')).toBe(false);
  });

  it('computes only added or modified 1-based line numbers', () => {
    const oldYaml = [
      'apiVersion: v1',
      'kind: Pod',
      'spec:',
      '  containers:',
      '    - image: assdas',
      '      name: container-0',
    ].join('\n');
    const newYaml = [
      'apiVersion: v1',
      'kind: Pod',
      'spec:',
      '  containers:',
      '    - image: nginx:latest',
      '      name: container-0',
    ].join('\n');

    expect(computeChangedLineNumbers(oldYaml, newYaml)).toStrictEqual([5]);
  });

  it('extracts per-change reasons from trailing json block and resolves them by line', () => {
    const raw = [
      '```yaml',
      'apiVersion: v1',
      'kind: Pod',
      '```',
      '```json',
      '[{"match": "containerPort: 80", "reason": "Replaced invalid port ppppp with 80"}]',
      '```',
    ].join('\n');

    expect(extractYamlFromResponse(raw)).toBe('apiVersion: v1\nkind: Pod');

    const reasons = extractChangeReasons(raw);

    expect(reasons).toStrictEqual([{
      match:  'containerPort: 80',
      reason: 'Replaced invalid port ppppp with 80',
    }]);
    expect(resolveLineReason('      - containerPort: 80', reasons, 'Fallback')).toBe('Replaced invalid port ppppp with 80');
  });

  it('streams YAML via ephemeral WebSocket, ignores thinking/control chunks, and cleans up chatId', async() => {
    const promise = requestYamlAutofill({
      prompt:        'Fill YAML',
      context:       [{
        tag:   'cluster',
        value: 'local'
      }],
      wsUrl:         'wss://example/ws',
      deleteChatUrl: (id) => `/api/chats/${ id }`,
    });

    const ws = MockWebSocket.instances[0];

    ws.onopen?.();
    expect(JSON.parse(ws.sent[0])).toMatchObject({
      prompt:  'Fill YAML',
      context: { cluster: 'local' },
    });

    ws.emitMessage(`${ Tag.ChatMetadataStart }{"chatId":"temp-123"}${ Tag.ChatMetadataEnd }`);
    ws.emitMessage(Tag.MessageStart);
    ws.emitMessage(Tag.ThinkingStart);
    ws.emitMessage('internal reasoning');
    ws.emitMessage(Tag.ThinkingEnd);
    ws.emitMessage(`${ Tag.AgentMetadataStart }{"recommended":"rancher"}${ Tag.AgentMetadataEnd }`);
    ws.emitMessage('```yaml\n');
    ws.emitMessage('apiVersion: apps/v1\nkind: Deployment\n');
    ws.emitMessage('```');
    ws.emitMessage(Tag.MessageEnd);

    await expect(promise).resolves.toBe('apiVersion: apps/v1\nkind: Deployment');
    expect(ws.close).toHaveBeenCalled();
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/chats/temp-123', { method: 'DELETE' });
  });

  it('rejects when Liz returns an error frame', async() => {
    const promise = requestYamlAutofill({
      prompt: 'Fill YAML',
      wsUrl:  'wss://example/ws',
    });

    const ws = MockWebSocket.instances[0];

    ws.onopen?.();
    ws.emitMessage(`${ Tag.ChatErrorStart }{"message":"LLM unavailable"}${ Tag.ChatErrorEnd }`);

    await expect(promise).rejects.toThrow('LLM unavailable');
    expect(ws.close).toHaveBeenCalled();
  });
});
