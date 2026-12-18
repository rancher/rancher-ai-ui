import { mount } from '@vue/test-utils';
import MessageComponent from '../index.vue';
import { ConfirmationActionType, ConfirmationStatus, Role } from '../../../types';

jest.mock('@components/RcButton/RcButton.vue', () => ({ default: {} }));
jest.mock('vuex', () => ({ useStore: () => ({ getters: { 'i18n/t': (key: string) => key } }) }));

const requiredSetup = () => {
  return {
    global: {
      stubs:      {
        RcButton:   true,
        UserAvatar: true
      },
      directives: {
        'clean-tooltip': jest.fn(),
        'clean-html':    jest.fn(),
      },
    }
  };
};

describe('message/index.vue', () => {
  it('should show user message', () => {
    const cleanHtmlSpy = jest.fn();

    const wrapper = mount(MessageComponent, {
      ...requiredSetup(),
      directives: {
        'clean-tooltip': jest.fn(),
        'clean-html':    cleanHtmlSpy,
      },
      props: {
        message: {
          id:                      'msg-1',
          role:                    Role.User,
          formattedMessageContent: 'Hello, world!',
          createdAt:               new Date().toISOString(),
        },
        disabled: false,
      },
    });

    const formattedMessageContent = wrapper.find('[data-testid="rancher-ai-ui-chat-message-formatted-content"]');

    expect(formattedMessageContent.exists()).toBe(true);
    expect(cleanHtmlSpy).toHaveBeenCalled();

    const callArgs = cleanHtmlSpy.mock.calls[0][1];

    expect(callArgs.value).toBe('Hello, world!');
  });

  describe('copy button', () => {
    const writeText = jest.fn();

    beforeEach(() => {
      writeText.mockReset();
      Object.defineProperty(navigator, 'clipboard', {
        value:        { writeText },
        configurable: true,
      });
    });

    const mountMessage = (message: Record<string, unknown>) => mount(MessageComponent, {
      ...requiredSetup(),
      props: {
        message: {
          id:        'msg-1',
          role:      Role.Assistant,
          createdAt: new Date().toISOString(),
          ...message,
        } as any,
        disabled: false,
      },
    });

    const clickCopy = async(wrapper: ReturnType<typeof mountMessage>) => {
      await wrapper.find('[data-testid="rancher-ai-ui-bubble-btn-icon-copy"]').trigger('click');
    };

    it('should copy the cleaned message text followed by the external tool call', async() => {
      const wrapper = mountMessage({
        messageContent: 'Let me begin with the <b>implementation</b>.',
        confirmation:   {
          status:  ConfirmationStatus.Confirmed,
          actions: [{
            type: ConfirmationActionType.External,
            tool: {
              name: 'run',
              args: { cmd: 'ls <none>' }
            },
          }],
        },
      });

      await clickCopy(wrapper);

      expect(writeText).toHaveBeenCalledWith([
        'Let me begin with the implementation.',
        '',
        'ai.confirmation.message.operation.external.tool: run',
        'ai.confirmation.message.operation.external.args:',
        'cmd: ls <none>',
      ].join('\n'));
    });

    it('should copy only the external tool call when the message has no text', async() => {
      const wrapper = mountMessage({
        confirmation: {
          status:  ConfirmationStatus.Canceled,
          actions: [{
            type: ConfirmationActionType.External,
            tool: {
              name: 'run',
              args: 'kubectl get pods'
            },
          }],
        },
      });

      await clickCopy(wrapper);

      expect(writeText).toHaveBeenCalledWith('ai.confirmation.message.operation.external.tool: run\nai.confirmation.message.operation.external.args:\nkubectl get pods');
    });

    it('should copy the cleaned message text when there is no confirmation', async() => {
      const wrapper = mountMessage({ messageContent: '<b>Hello</b> world' });

      await clickCopy(wrapper);

      expect(writeText).toHaveBeenCalledWith('Hello world');
    });

    it('should copy the cleaned message text without tool text for built-in confirmations', async() => {
      const wrapper = mountMessage({
        messageContent: 'Creating the pod.',
        confirmation:   {
          status:  ConfirmationStatus.Confirmed,
          actions: [{
            type:     ConfirmationActionType.Create,
            resource: {
              kind:    'Pod',
              name:    'p',
              cluster: 'local'
            },
          }],
        },
      });

      await clickCopy(wrapper);

      expect(writeText).toHaveBeenCalledWith('Creating the pod.');
    });

    it('should not copy anything when the message is empty', async() => {
      const wrapper = mountMessage({ messageContent: '' });

      await clickCopy(wrapper);

      expect(writeText).not.toHaveBeenCalled();
    });

    it('should not copy anything when the text is empty after cleaning tags', async() => {
      const wrapper = mountMessage({ messageContent: '<br>' });

      await clickCopy(wrapper);

      expect(writeText).not.toHaveBeenCalled();
    });
  });
});