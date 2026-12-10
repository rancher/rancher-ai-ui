import { shallowMount } from '@vue/test-utils';
import { defineComponent } from 'vue';
import { useStore } from 'vuex';
import { useExtensionManager } from '@shell/apis';
import WidgetsDashboard from '../index.vue';

jest.mock('vuex', () => ({
  ...jest.requireActual('vuex'),
  useStore: jest.fn()
}));
jest.mock('@shell/apis', () => ({ useExtensionManager: jest.fn() }));
jest.mock('@components/RcButton/RcButton.vue', () => ({
  __esModule: true,
  default:    {
    name:     'RcButton',
    template: '<button class="rc-button" @click="$emit(\'click\')"><slot /></button>',
    props:    ['variant', 'disabled', 'small'],
    emits:    ['click']
  }
}));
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

function mount(view: unknown, registered: Record<string, unknown>) {
  (useStore as jest.Mock).mockReturnValue({ getters: { 'i18n/t': (key: string) => key } });
  (useExtensionManager as jest.Mock).mockReturnValue({
    listDynamic: () => Object.keys(registered),
    getDynamic:  (_: string, name: string) => registered[name],
  });

  return shallowMount(WidgetsDashboard, {
    props:  {
      value: {
        view,
        cluster: 'local'
      }
    },
    global: {
      mocks:      { t: (key: string) => key },
      directives: { 'clean-tooltip': {} }
    },
  });
}

describe('widgets dashboard staging page', () => {
  const view = JSON.stringify({
    name:    'Pods',
    widgets: [{
      kind:     'table',
      resource: 'pod'
    }, { kind: 'unknown' }]
  });

  it('draws each widget with the component Configurable Views registered for its kind', () => {
    const wrapper = mount(view, { 'configurable-views-widget-table': TableWidget });
    const widget = wrapper.findComponent(TableWidget);

    expect(widget.props('widget')).toMatchObject({
      kind:     'table',
      resource: 'pod',
      cluster:  'local'
    });
    expect(wrapper.find('[data-testid="rancher-ai-ui-staging-widgets-dashboard-widget-unknown"]').text()).toBe('');
    expect(wrapper.findAllComponents({ name: 'Banner' })).toHaveLength(1);
  });

  it('asks to install Configurable Views when it registered no widget', () => {
    const wrapper = mount(view, { 'other-extension-component': TableWidget });

    expect(wrapper.find('[data-testid="rancher-ai-ui-staging-widgets-dashboard-missing-extension"]').exists()).toBe(true);
    expect(wrapper.findComponent(TableWidget).exists()).toBe(false);
  });

  it('closes on request', async() => {
    const wrapper = mount(view, {});

    await wrapper.findComponent({ name: 'RcButton' }).trigger('click');

    expect(wrapper.emitted('close')).toHaveLength(1);
  });
});
