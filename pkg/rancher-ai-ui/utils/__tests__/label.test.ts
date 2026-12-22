import { describe, it, expect } from '@jest/globals';
import { toLinkLabel, extractExternalToolsText, extractMessageCopyText, extractMessageText } from '../label';
import { ConfirmationActionType, ConfirmationStatus, FormattedMessage, Message } from '../../types';

describe('toLinkLabel', () => {
  describe('Basic URL formatting', () => {
    it('should convert hyphen-separated words to title case', () => {
      expect(toLinkLabel('https://example.com/my-link-name')).toBe('My Link Name');
    });

    it('should convert underscore-separated words to title case', () => {
      expect(toLinkLabel('https://example.com/my_link_name')).toBe('My Link Name');
    });

    it('should handle single word URLs', () => {
      expect(toLinkLabel('https://example.com/documentation')).toBe('Documentation');
    });

    it('should handle mixed case URLs', () => {
      expect(toLinkLabel('https://example.com/MyLinkName')).toBe('My Link Name');
    });

    it('should handle URLs with numbers (startCase separates numbers with spaces)', () => {
      expect(toLinkLabel('https://example.com/api-v2-docs')).toBe('Api V 2 Docs');
    });

    it('should handle URLs with special characters converted to spaces', () => {
      expect(toLinkLabel('https://example.com/doc-123')).toBe('Doc 123');
    });
  });

  describe('Trailing slash handling', () => {
    it('should remove trailing slash before processing', () => {
      expect(toLinkLabel('https://example.com/my-link-name/')).toBe('My Link Name');
    });

    it('should handle URLs without trailing slash', () => {
      expect(toLinkLabel('https://example.com/my-link-name')).toBe('My Link Name');
    });

    it('should handle root URLs with trailing slash', () => {
      expect(toLinkLabel('https://example.com/')).toBe('Example Com');
    });
  });

  describe('Edge cases', () => {
    it('should return "Link" for empty URL', () => {
      expect(toLinkLabel('')).toBe('Link');
    });

    it('should extract domain when URL has no path', () => {
      expect(toLinkLabel('https://example.com')).toBe('Example Com');
    });

    it('should handle URLs with query parameters (startCase converts ? to space)', () => {
      expect(toLinkLabel('https://example.com/my-link-name?param=value')).toBe('My Link Name Param Value');
    });

    it('should handle URLs with fragments (startCase converts # to space)', () => {
      expect(toLinkLabel('https://example.com/my-link-name#section')).toBe('My Link Name Section');
    });

    it('should handle deeply nested URLs', () => {
      expect(toLinkLabel('https://example.com/path/to/my-link-name')).toBe('My Link Name');
    });

    it('should return "Link" when lastChunk is only hyphens (startCase returns empty string)', () => {
      expect(toLinkLabel('https://example.com/---')).toBe('Link');
    });

    it('should handle URLs with spaces', () => {
      expect(toLinkLabel('https://example.com/my link name')).toBe('My Link Name');
    });
  });

  describe('Real-world examples', () => {
    it('should format documentation URLs', () => {
      expect(toLinkLabel('https://docs.example.com/api-reference/')).toBe('Api Reference');
    });

    it('should format GitHub URLs', () => {
      expect(toLinkLabel('https://github.com/user/my-awesome-repo')).toBe('My Awesome Repo');
    });

    it('should format blog post URLs', () => {
      expect(toLinkLabel('https://blog.example.com/how-to-deploy-app')).toBe('How To Deploy App');
    });

    it('should format resource URLs with IDs', () => {
      expect(toLinkLabel('https://example.com/resources/resource-123')).toBe('Resource 123');
    });

    it('should format status page URLs', () => {
      expect(toLinkLabel('https://status.example.com/incidents/incident-456/')).toBe('Incident 456');
    });
  });

  describe('Null and undefined handling', () => {
    it('should handle null-like URLs gracefully', () => {
      expect(toLinkLabel('null')).toBe('Null');
    });

    it('should handle undefined-like URLs gracefully', () => {
      expect(toLinkLabel('undefined')).toBe('Undefined');
    });
  });
});

describe('extractMessageCopyText', () => {
  const labels: Record<string, string> = {
    'ai.confirmation.message.operation.external.tool': 'Calling tool',
    'ai.confirmation.message.operation.external.args': 'With args',
  };
  const t = (key: string) => labels[key] || key;
  const cleanText = (text: string) => text.replace(/<[^>]*>/g, '').trim();

  const buildMessage = (overrides: Partial<FormattedMessage> = {}, actions?: any[]): FormattedMessage => ({
    role:           'assistant',
    messageContent: 'Let me begin with the implementation.',
    ...(actions ? {
      confirmation: {
        actions,
        status: ConfirmationStatus.Pending
      }
    } : {}),
    ...overrides,
  } as FormattedMessage);

  it('should append external tool name and object args as YAML', () => {
    const message = buildMessage({}, [{
      type:   ConfirmationActionType.External,
      tool:   {
        name: 'externalTool',
        args: {
          id:      'my-id',
          command: 'ls <none> && echo "a"'
        }
      },
      detail: 'This action cannot be undone.',
    }]);

    expect(extractMessageCopyText(message, t, cleanText)).toBe([
      'Let me begin with the implementation.',
      '',
      'Calling tool: externalTool',
      'With args:',
      'id: my-id',
      'command: ls <none> && echo "a"',
      'This action cannot be undone.',
    ].join('\n'));
  });

  it('should copy string args as-is', () => {
    const message = buildMessage({}, [{
      type: ConfirmationActionType.External,
      tool: {
        name: 'run',
        args: 'kubectl get pods -n <ns>'
      },
    }]);

    expect(extractMessageCopyText(message, t, cleanText)).toBe(
      'Let me begin with the implementation.\n\nCalling tool: run\nWith args:\nkubectl get pods -n <ns>'
    );
  });

  it('should copy only the tool text when there is no message text', () => {
    const message = buildMessage({ messageContent: '' }, [{
      type: ConfirmationActionType.External,
      tool: {
        name: 'run',
        args: { a: 1 }
      },
    }]);

    expect(extractMessageCopyText(message, t, cleanText)).toBe('Calling tool: run\nWith args:\na: 1');
  });

  it('should not change the copied text of messages without external tool confirmations', () => {
    const plain = buildMessage({ messageContent: '<b>Hello</b> world' });
    const builtIn = buildMessage({}, [{
      type:     ConfirmationActionType.Create,
      resource: {
        kind:    'Pod',
        name:    'p',
        cluster: 'local'
      },
    }]);

    expect(extractMessageCopyText(plain, t, cleanText)).toBe('Hello world');
    expect(extractMessageCopyText(plain, t)).toBe('<b>Hello</b> world');
    expect(extractMessageCopyText(builtIn, t, cleanText)).toBe('Let me begin with the implementation.');
    expect(extractExternalToolsText(builtIn, t)).toBe('');
  });
});

describe('extractExternalToolsText', () => {
  const t = (key: string) => (key.endsWith('.tool') ? 'Calling tool' : 'With args');
  const withActions = (actions: any[]): Message => ({
    role:         'assistant',
    confirmation: {
      actions,
      status: ConfirmationStatus.Confirmed
    },
  } as unknown as Message);

  it('should separate multiple external actions with a blank line and skip built-in actions', () => {
    const message = withActions([
      {
        type: ConfirmationActionType.External,
        tool: {
          name: 'first',
          args: 'a'
        }
      },
      {
        type:     ConfirmationActionType.Delete,
        resource: {
          kind:    'Pod',
          name:    'p',
          cluster: 'local'
        }
      },
      {
        type:   ConfirmationActionType.External,
        tool:   {
          name: 'second',
          args: ['x', 'z']
        },
        detail: '  Be careful.  '
      },
    ]);

    expect(extractExternalToolsText(message, t)).toBe([
      'Calling tool: first',
      'With args:',
      'a',
      '',
      'Calling tool: second',
      'With args:',
      '- x',
      '- z',
      'Be careful.',
    ].join('\n'));
  });

  it('should skip external actions without a tool name or with undefined args', () => {
    const message = withActions([
      {
        type: ConfirmationActionType.External,
        tool: { args: { a: 1 } }
      },
      {
        type: ConfirmationActionType.External,
        tool: { name: 'noArgs' }
      },
      { type: ConfirmationActionType.External },
      null,
    ]);

    expect(extractExternalToolsText(message, t)).toBe('');
  });

  it('should keep the labels when args are null or an empty string', () => {
    expect(extractExternalToolsText(withActions([{
      type: ConfirmationActionType.External,
      tool: {
        name: 'nullArgs',
        args: null
      }
    }]), t)).toBe('Calling tool: nullArgs\nWith args:\nnull');

    expect(extractExternalToolsText(withActions([{
      type: ConfirmationActionType.External,
      tool: {
        name: 'emptyArgs',
        args: ''
      }
    }]), t)).toBe('Calling tool: emptyArgs\nWith args:');
  });

  it('should fall back to String(args) when the args cannot be dumped as YAML', () => {
    const message = withActions([{
      type: ConfirmationActionType.External,
      tool: {
        name: 'fn',
        args: {
          toString: () => 'custom',
          fn:       () => 1
        }
      }
    }]);

    expect(extractExternalToolsText(message, t)).toBe('Calling tool: fn\nWith args:\ncustom');
  });

  it('should return an empty string when the message has no confirmation', () => {
    expect(extractExternalToolsText({ role: 'assistant' } as unknown as Message, t)).toBe('');
  });
});

describe('extractMessageCopyText with summary and thinking content', () => {
  const t = (key: string) => (key.endsWith('.tool') ? 'Calling tool' : 'With args');
  const external = {
    type: ConfirmationActionType.External,
    tool: {
      name: 'run',
      args: { ns: '<ns>' }
    }
  };

  it('should include thinking and summary content before the tool text', () => {
    const message = {
      role:            'assistant',
      showThinking:    true,
      thinkingContent: 'Thinking...',
      summaryContent:  '<summary>Summary</summary>',
      messageContent:  'Details',
      confirmation:    {
        actions: [external],
        status:  ConfirmationStatus.Confirmed
      },
    } as unknown as FormattedMessage;

    expect(extractMessageCopyText(message, t, (text) => text.replace(/<[^>]*>/g, ''))).toBe(
      'Thinking...\nSummary\nDetails\n\nCalling tool: run\nWith args:\nns: <ns>'
    );
  });
});

describe('extractMessageText', () => {
  it('should not include external tool text (used by edit-before-resend)', () => {
    const message = {
      role:           'assistant',
      messageContent: 'Hello',
      confirmation:   {
        actions: [{
          type: ConfirmationActionType.External,
          tool: {
            name: 'run',
            args: 'x'
          }
        }],
        status: ConfirmationStatus.Pending
      },
    } as unknown as FormattedMessage;

    expect(extractMessageText(message)).toBe('Hello');
  });
});
