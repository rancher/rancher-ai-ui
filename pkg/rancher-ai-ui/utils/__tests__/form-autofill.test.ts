import { Tag } from '../../types';
import {
  buildFormAutofillPrompt,
  extractFormUpdatesFromResponse,
  requestFormAutofill,
} from '../form-autofill';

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

describe('form-autofill utils', () => {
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

  it('extracts form updates from fenced json blocks and raw json arrays', () => {
    const fenced = '```json\n[{"id":"field-0","value":"nginx-pod","reason":"Set valid pod name"}]\n```';

    expect(extractFormUpdatesFromResponse(fenced)).toStrictEqual([{
      id:     'field-0',
      value:  'nginx-pod',
      reason: 'Set valid pod name',
    }]);
    expect(extractFormUpdatesFromResponse('Not JSON prose')).toStrictEqual([]);
  });

  it('builds prompts for create and fix modes', () => {
    const fields = [{
      id:       'field-0',
      label:    'Container Image',
      type:     'text',
      value:    '',
      required: true,
    }];

    const createPrompt = buildFormAutofillPrompt({
      pageTitle: 'Pod: Create',
      fields,
      mode:      'fill',
      isCreate:  true,
    });

    expect(createPrompt).toContain('Pod: Create');
    expect(createPrompt).toContain('ONE single response');

    const fixPrompt = buildFormAutofillPrompt({
      pageTitle: 'Pod: nginx-pod',
      fields,
      mode:      'fix',
      isCreate:  false,
      status:    'ImagePullBackOff',
    });

    expect(fixPrompt).toContain('ImagePullBackOff');
    expect(fixPrompt).toContain('Do NOT call any tools');
  });

  it('streams form field updates via ephemeral WebSocket and cleans up chatId', async() => {
    const promise = requestFormAutofill({
      prompt:        'Fill form',
      wsUrl:         'wss://example/ws',
      deleteChatUrl: (id) => `/api/chats/${ id }`,
    });

    const ws = MockWebSocket.instances[0];

    ws.onopen?.();
    ws.emitMessage(`${ Tag.ChatMetadataStart }{"chatId":"form-123"}${ Tag.ChatMetadataEnd }`);
    ws.emitMessage(Tag.MessageStart);
    ws.emitMessage('```json\n[{"id":"field-0","value":"nginx:alpine","reason":"Valid image"}]\n```');
    ws.emitMessage(Tag.MessageEnd);

    await expect(promise).resolves.toStrictEqual([{
      id:     'field-0',
      value:  'nginx:alpine',
      reason: 'Valid image',
    }]);
    expect(ws.close).toHaveBeenCalled();
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/chats/form-123', { method: 'DELETE' });
  });
});
