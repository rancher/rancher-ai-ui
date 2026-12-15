import { mount } from '@vue/test-utils';
import AddContext from '../AddContext.vue';

jest.mock('@components/RcDropdown', () => ({
  RcDropdown:        {
    name:     'RcDropdown',
    emits:    ['update:open'],
    template: '<div><slot /><slot name="dropdownCollection" /></div>'
  },
  RcDropdownTrigger: { template: '<button><slot /></button>' },
  RcDropdownItem:    {
    props:    ['disabled'],
    emits:    ['click'],
    template: '<div :disabled="disabled || undefined" @click="$emit(\'click\')"><slot /></div>'
  },
}));

jest.mock('vuex', () => ({ useStore: () => ({}) }));

jest.mock('@shell/composables/useI18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const options = [
  {
    id:    'snapshot',
    label: 'Take a snapshot of the UI',
    icon:  'icon-snapshot'
  },
  {
    id:    'other',
    label: 'Other option',
    icon:  'icon-upload'
  },
];

const factory = (props = {}) => mount(AddContext, {
  props:  {
    options,
    ...props
  },
  global: { directives: { 'clean-tooltip': jest.fn() } },
});

describe('AddContext.vue', () => {
  it('should render an accessible "+" trigger', () => {
    const wrapper = factory();
    const trigger = wrapper.find('[data-testid="rancher-ai-ui-chat-console-add-context"]');

    expect(trigger.attributes('aria-label')).toBe('ai.console.addContext.label');
    expect(trigger.find('i.icon-plus').exists()).toBe(true);
  });

  it('should render one menu item per option with its icon and label', () => {
    const wrapper = factory();
    const snapshot = wrapper.find('[data-testid="rancher-ai-ui-chat-console-add-context-snapshot"]');

    expect(snapshot.text()).toBe('Take a snapshot of the UI');
    expect(snapshot.find('i.icon-snapshot').exists()).toBe(true);
    expect(wrapper.find('[data-testid="rancher-ai-ui-chat-console-add-context-other"]').exists()).toBe(true);
  });

  it('should emit the option id when an option is clicked', async() => {
    const wrapper = factory();

    await wrapper.find('[data-testid="rancher-ai-ui-chat-console-add-context-snapshot"]').trigger('click');

    expect(wrapper.emitted('select')).toStrictEqual([['snapshot']]);
  });

  it('should mark the trigger as active', () => {
    const wrapper = factory({ active: true });

    expect(wrapper.find('[data-testid="rancher-ai-ui-chat-console-add-context"]').classes()).toContain('active');
  });

  it('should emit open when the menu is opened, so the options can be refreshed', async() => {
    const wrapper = factory();
    const dropdown = wrapper.findComponent({ name: 'RcDropdown' });

    dropdown.vm.$emit('update:open', true);
    dropdown.vm.$emit('update:open', false);

    expect(wrapper.emitted('open')).toHaveLength(1);
  });

  it('should disable the options when the control is disabled', () => {
    const wrapper = factory({ disabled: true });

    expect(wrapper.find('[data-testid="rancher-ai-ui-chat-console-add-context-other"]').attributes('disabled')).toBeDefined();
  });
});
