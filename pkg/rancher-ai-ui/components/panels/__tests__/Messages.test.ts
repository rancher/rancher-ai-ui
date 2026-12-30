import { shallowMount } from '@vue/test-utils';
import Messages from '../Messages.vue';
import Planning from '../../message/template/Planning.vue';
import {
  ConfirmationStatus, Message, MessagePhase, MessagePlanningStatus, MessageTemplateComponent, Role
} from '../../../types';

jest.mock('@shell/composables/useI18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('vuex', () => ({ useStore: () => ({ getters: {} }) }));
jest.mock('@components/RcButton/RcButton.vue', () => ({
  default: {
    name:     'RcButton',
    template: '<button />'
  }
}));

describe('Messages.vue - plan actions', () => {
  const plan = {
    id:              '1',
    role:            Role.Assistant,
    completed:       true,
    templateContent: {
      component: MessageTemplateComponent.Planning,
      content:   {}
    },
    planningContent: {
      messageId: '1',
      approval:  true,
      status:    MessagePlanningStatus.InProgress,
      tasks:     []
    }
  } as unknown as Message;

  const signIn = (completed: boolean) => ({
    id:              '2',
    role:            Role.System,
    completed,
    templateContent: {
      component: MessageTemplateComponent.McpAuthenticationRequest,
      content:   {}
    }
  } as Message);

  const confirmation = {
    id:           '2',
    role:         Role.Assistant,
    completed:    true,
    confirmation: { status: ConfirmationStatus.Pending }
  } as Message;

  it.each([
    ['a pending OAuth2 request', signIn(false), true],
    ['an ended OAuth2 request', signIn(true), false],
    ['a pending confirmation', confirmation, false],
  ])('should tell the plan about %s', (_case, message, expected) => {
    const wrapper = shallowMount(Messages, {
      props: {
        activeChatId:    'chat-1',
        messages:        [plan, message],
        processingState: { phase: MessagePhase.AwaitingConfirmation }
      },
      global: { stubs: { Planning } }
    });

    expect(wrapper.findComponent({ name: 'StatusInfo' }).props('pendingAuthentication')).toBe(expected);
    wrapper.unmount();
  });
});
