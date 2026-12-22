import { shallowMount } from '@vue/test-utils';
import { useStore } from 'vuex';
import ShowWidgets from '../ShowWidgets.vue';

const mockOpen = jest.fn();

jest.mock('vuex', () => ({
  ...jest.requireActual('vuex'),
  useStore: jest.fn()
}));
jest.mock('@components/RcButton/RcButton.vue', () => ({
  __esModule: true,
  default:    {
    name:     'RcButton',
    template: '<button class="rc-button" @click="$emit(\'click\')"><slot /></button>',
    props:    ['variant', 'disabled', 'small'],
    emits:    ['click']
  }
}));
jest.mock('../../../../composables/useStagingComposable', () => ({ useStagingComposable: () => ({ open: mockOpen }) }));

const view = JSON.stringify({
  name:    'Pods',
  widgets: [{
    kind:        'table',
    resource:    'pod',
    fromCluster: true
  }]
});

function mount(input: Record<string, unknown>, props: Record<string, unknown> = {}) {
  (useStore as jest.Mock).mockReturnValue({ getters: { 'i18n/t': (key: string, args: Record<string, unknown>) => `${ key }:${ JSON.stringify(args) }` } });

  return shallowMount(ShowWidgets, {
    props:  {
      tool: {
        toolName: 'show-widgets',
        input
      },
      ...props
    },
    global: { directives: { 'clean-tooltip': {} } },
  });
}

describe('show-widgets tool', () => {
  beforeEach(() => mockOpen.mockClear());

  it('opens the widgets dashboard staging page with the view the LLM returned', async() => {
    const wrapper = mount({
      view,
      cluster: 'local',
      title:   'Pods in local'
    });

    await wrapper.find('[data-testid="rancher-ai-ui-tool-show-widgets"]').trigger('click');

    expect(mockOpen).toHaveBeenCalledWith({
      component: { name: 'widgets-dashboard' },
      data:      {
        view,
        cluster: 'local',
        title:   'Pods in local'
      },
    });
  });

  it('shows nothing when the view has no widget', () => {
    expect(mount({
      view:    '{"widgets": []}',
      cluster: 'local'
    }).html()).not.toContain('button');
    expect(mount({
      view:    'not json',
      cluster: 'local'
    }).html()).not.toContain('button');
  });

  it('does not open the dashboard while disabled', async() => {
    const wrapper = mount({
      view,
      cluster: 'local'
    }, { disabled: true });

    await wrapper.find('[data-testid="rancher-ai-ui-tool-show-widgets"]').trigger('click');

    expect(mockOpen).not.toHaveBeenCalled();
  });
});
