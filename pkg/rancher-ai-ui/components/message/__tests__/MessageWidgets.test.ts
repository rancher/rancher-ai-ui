import { shallowMount } from '@vue/test-utils';
import { defineComponent } from 'vue';
import { useStore } from 'vuex';
import { useExtensionManager } from '@shell/apis';
import MessageWidgets from '../MessageWidgets.vue';

jest.mock('vuex', () => ({
  ...jest.requireActual('vuex'),
  useStore: jest.fn()
}));
jest.mock('@shell/apis', () => ({ useExtensionManager: jest.fn() }));
jest.mock('@components/Banner/Banner.vue', () => ({
  __esModule: true,
  default:    {
    name:     'Banner',
    template: '<div class="banner" />',
    props:    ['color', 'label']
  }
}));

const TableWidget = defineComponent({
  name:     'TableWidget',
  props:    {
    widget: {
      type:    Object,
      default: null
    },
    nodeId: {
      type:    String,
      default: ''
    },
    gap:    {
      type:    Number,
      default: 0
    },
  },
  template: '<div />'
});

function mount(
  tools: { toolName: string; input: Record<string, unknown> }[],
  registered: Record<string, unknown> = { 'configurable-views-widget-table': TableWidget }
) {
  (useStore as jest.Mock).mockReturnValue({ getters: { 'i18n/t': (key: string) => key } });
  (useExtensionManager as jest.Mock).mockReturnValue({
    listDynamic: () => Object.keys(registered),
    getDynamic:  (_: string, name: string) => registered[name],
  });

  return shallowMount(MessageWidgets, { props: { tools } });
}

describe('MessageWidgets.vue', () => {
  const view = JSON.stringify({
    name:    'Pods',
    widgets: [{
      kind:     'table',
      resource: 'pod'
    }, { kind: 'unknown' }]
  });

  it('renders widgets inline with the registered Configurable Views component and warns on unknown kinds', () => {
    const wrapper = mount([{
      toolName: 'show-widgets',
      input:    {
        view,
        cluster: 'local'
      }
    }]);
    const widget = wrapper.findComponent(TableWidget);

    expect(wrapper.find('[data-testid="rancher-ai-ui-chat-message-widgets"]').exists()).toBe(true);
    expect(widget.exists()).toBe(true);
    expect(widget.props('widget')).toMatchObject({
      kind:     'table',
      resource: 'pod',
      cluster:  'local'
    });
    expect(wrapper.find('[data-testid="rancher-ai-ui-chat-message-widget-unknown"]').exists()).toBe(true);
    expect(wrapper.findAllComponents({ name: 'Banner' })).toHaveLength(1);
  });

  it('shows a warning banner when Configurable Views registered no widgets', () => {
    const wrapper = mount([{
      toolName: 'show-widgets',
      input:    {
        view,
        cluster: 'local'
      }
    }], { 'other-extension-component': TableWidget });

    expect(wrapper.find('[data-testid="rancher-ai-ui-chat-message-widgets-missing-extension"]').exists()).toBe(true);
    expect(wrapper.findComponent(TableWidget).exists()).toBe(false);
  });

  it('renders nothing when no tool has valid widgets', () => {
    const wrapper = mount([{
      toolName: 'show-widgets',
      input:    {
        view:    '{"widgets": []}',
        cluster: 'local'
      }
    }]);

    expect(wrapper.find('[data-testid="rancher-ai-ui-chat-message-widgets"]').exists()).toBe(false);
  });
});
