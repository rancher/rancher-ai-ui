import { mount } from '@vue/test-utils';
import SelectContext from '../SelectContext.vue';
import { Context, ContextTag } from '../../../types';

jest.mock('@components/RcDropdown', () => ({
  RcDropdown:        { template: '<div><slot /><slot name="dropdownCollection" /></div>' },
  RcDropdownTrigger: { template: '<button class="context-trigger"><slot /></button>' },
  RcDropdownItem:    {
    emits:    ['click'],
    template: '<div @click="$emit(\'click\')"><slot /></div>'
  },
}));

jest.mock('@components/RcButton/RcButton.vue', () => ({
  emits:    ['click'],
  template: '<button @click="$emit(\'click\')"><slot /></button>'
}));

jest.mock('vuex', () => ({ useStore: () => ({}) }));

jest.mock('@shell/composables/useI18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const clusterCtx: Context = {
  tag:         ContextTag.CLUSTER,
  value:       'local',
  valueLabel:  'local',
  description: 'Cluster',
  icon:        'icon-cluster',
};

const namespaceCtx: Context = {
  tag:         ContextTag.NAMESPACE,
  value:       'default',
  description: 'Namespace',
  icon:        'icon-namespace',
};

const snapshotCtx: Context = {
  tag:         ContextTag.SNAPSHOT,
  value:       { page: { path: '/c/local/explorer' } },
  valueLabel:  'Snapshot',
  description: 'Snapshot',
  icon:        'icon-search',
};

const factory = (props = {}) => mount(SelectContext, {
  props: {
    options: [clusterCtx, namespaceCtx],
    manual:  [],
    ...props,
  },
  global: { directives: { 'clean-tooltip': jest.fn() } },
});

describe('SelectContext.vue', () => {
  it('keeps removed provided context removed when adding manual context', async() => {
    const wrapper = factory();

    // Remove the namespace tag
    await wrapper.find('[data-testid="rancher-ai-ui-context-tag-default"]').element.parentElement!
      .querySelector('.vs__deselect')!
      .dispatchEvent(new MouseEvent('click'));

    expect(wrapper.find('[data-testid="rancher-ai-ui-context-tag-default"]').exists()).toBe(false);
    expect(wrapper.find('.context-reset button').exists()).toBe(true);

    // Add manual snapshot context (and even pass a new options array with the same provided items)
    await wrapper.setProps({
      options: [clusterCtx, namespaceCtx],
      manual:  [snapshotCtx],
    } as any);

    expect(wrapper.find('[data-testid="rancher-ai-ui-context-tag-default"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="rancher-ai-ui-context-tag-local"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="rancher-ai-ui-context-tag-Snapshot"]').exists()).toBe(true);

    const emittedUpdates = wrapper.emitted('update') || [];
    const lastUpdate = emittedUpdates[emittedUpdates.length - 1][0] as Context[];

    expect(lastUpdate).toStrictEqual([clusterCtx, snapshotCtx]);
  });

  it('restores only provided context and emits reset when clicking Reset', async() => {
    const wrapper = factory();

    // Remove namespace and add snapshot
    await wrapper.find('[data-testid="rancher-ai-ui-context-tag-default"]').element.parentElement!
      .querySelector('.vs__deselect')!
      .dispatchEvent(new MouseEvent('click'));

    await wrapper.setProps({ manual: [snapshotCtx] } as any);

    // Click Reset
    await wrapper.find('.context-reset button').trigger('click');

    expect(wrapper.emitted('reset')).toHaveLength(1);

    // Simulate parent clearing manual context in store
    await wrapper.setProps({ manual: [] } as any);

    expect(wrapper.find('[data-testid="rancher-ai-ui-context-tag-local"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="rancher-ai-ui-context-tag-default"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="rancher-ai-ui-context-tag-Snapshot"]').exists()).toBe(false);
    expect(wrapper.find('.context-reset button').exists()).toBe(false);

    const emittedUpdates = wrapper.emitted('update') || [];
    const lastUpdate = emittedUpdates[emittedUpdates.length - 1][0] as Context[];

    expect(lastUpdate).toStrictEqual([clusterCtx, namespaceCtx]);
  });

  it('emits remove:manual when removing a manual context tag', async() => {
    const wrapper = factory({ manual: [snapshotCtx] });

    await wrapper.find('[data-testid="rancher-ai-ui-context-tag-Snapshot"]').element.parentElement!
      .querySelector('.vs__deselect')!
      .dispatchEvent(new MouseEvent('click'));

    expect(wrapper.emitted('remove:manual')).toStrictEqual([[snapshotCtx]]);
  });

  it('renders manual context even when there is no provided context', () => {
    const wrapper = factory({
      options: [],
      manual:  [snapshotCtx],
    });

    expect(wrapper.find('[data-testid="rancher-ai-ui-context-tag-Snapshot"]').exists()).toBe(true);
    expect(wrapper.find('.context-dropdown').exists()).toBe(false);
    expect(wrapper.find('.context-reset button').exists()).toBe(true);
  });
});
