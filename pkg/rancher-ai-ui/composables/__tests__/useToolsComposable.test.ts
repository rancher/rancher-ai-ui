import {
  describe, it, expect, beforeEach, afterEach, jest
} from '@jest/globals';
import { defineComponent } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { CONFIG_MAP } from '@shell/config/types';
import { AGENT_NAMESPACE, TOOLS_CONFIG_NAME } from '../../product';
import { ToolsDefinitionActionType } from '../../types';
import { warn } from '../../utils/log';
import mockToolsConfigData from '../../ui-tools.json';
import { useToolsComposable } from '../useToolsComposable';

let mockStore: any;

jest.mock('vuex', () => ({ useStore: () => mockStore }));
jest.mock('../../ui-tools.json', () => ({
  metadata: { annotations: {} },
  config:   {
    enabled:      true,
    systemPrompt: 'prompt',
    revision:     1
  },
  tools: [
    {
      name:     'show-yaml',
      enabled:  true,
      revision: 1,
      metadata: { 'rancher-version': '>=2.13.0' }
    },
    {
      name:     'future-tool',
      enabled:  true,
      revision: 1,
      metadata: { 'rancher-version': '>=3.0.0' }
    },
    {
      name:     'suggestions',
      enabled:  true,
      revision: 1,
      metadata: {}
    },
  ]
}));
jest.mock('../../utils/log', () => ({
  warn:  jest.fn(),
  error: jest.fn()
}));
jest.mock('../../utils/version', () => ({
  getRancherVersion: () => '2.14.0',
  uiVersion:         '1.0.0'
}));

const TOOLS_ID = `${ AGENT_NAMESPACE }/${ TOOLS_CONFIG_NAME }`;

function buildConfigMap(config: Record<string, any> = mockToolsConfigData.config, tools: any[] = mockToolsConfigData.tools) {
  return {
    metadata: {
      name:      TOOLS_CONFIG_NAME,
      namespace: AGENT_NAMESPACE
    },
    data:     {
      config: JSON.stringify({
        config,
        tools
      })
    },
    save: jest.fn(async() => undefined)
  };
}

async function mountComposable() {
  let composable: ReturnType<typeof useToolsComposable> | undefined;

  const wrapper = mount(defineComponent({
    setup() {
      composable = useToolsComposable();

      return {};
    },
    template: '<div></div>'
  }));

  await flushPromises();

  return {
    wrapper,
    composable: composable as ReturnType<typeof useToolsComposable>
  };
}

describe('useToolsComposable', () => {
  let wrapper: any;

  beforeEach(() => {
    jest.clearAllMocks();

    mockStore = {
      getters:  { 'management/byId': jest.fn(() => undefined) },
      dispatch: jest.fn()
    };
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
  });

  describe('function: getToolsSelector', () => {
    it('should fetch the tools ConfigMap on demand and return the Rancher-version-compatible tools', async() => {
      const configMap = buildConfigMap();

      mockStore.dispatch.mockResolvedValue(configMap);

      const mounted = await mountComposable();

      wrapper = mounted.wrapper;
      mockStore.dispatch.mockClear();

      const selector = await mounted.composable.getToolsSelector();

      expect(mockStore.dispatch).toHaveBeenCalledWith('management/find', {
        type: CONFIG_MAP,
        id:   TOOLS_ID
      });
      expect(selector).toStrictEqual({
        name:  TOOLS_CONFIG_NAME,
        tools: ['show-yaml', 'suggestions']
      });
    });

    it('should return the tools selector after the ConfigMap is unloaded from the store', async() => {
      const configMap = buildConfigMap();

      mockStore.dispatch.mockResolvedValue(configMap);

      const mounted = await mountComposable();

      wrapper = mounted.wrapper;

      // The store no longer holds the resource (garbage collected while navigating)
      mockStore.getters['management/byId'].mockReturnValue(undefined);

      const selector = await mounted.composable.getToolsSelector();

      expect(selector?.tools).toStrictEqual(['show-yaml', 'suggestions']);
    });

    it('should return undefined when UI tools are disabled', async() => {
      mockStore.dispatch.mockResolvedValue(buildConfigMap({
        ...mockToolsConfigData.config,
        enabled: false
      }));

      const mounted = await mountComposable();

      wrapper = mounted.wrapper;

      expect(await mounted.composable.getToolsSelector()).toBeUndefined();
    });

    it('should return undefined when a tools definition Update action is pending', async() => {
      // ConfigMap without tools differs from the UI definition: an Update action is required
      mockStore.dispatch.mockResolvedValue(buildConfigMap(mockToolsConfigData.config, []));

      const mounted = await mountComposable();

      wrapper = mounted.wrapper;
      // A ConfigMap with valid, enabled tools must still be ignored while the Update is pending
      mockStore.dispatch.mockResolvedValue(buildConfigMap());

      expect(mounted.composable.toolsRequiredAction.value).toBe(ToolsDefinitionActionType.Update);
      expect(await mounted.composable.getToolsSelector()).toBeUndefined();
    });

    it('should return undefined when a tools definition Create action is pending', async() => {
      // ConfigMap does not exist yet: a Create action is required
      mockStore.dispatch.mockRejectedValueOnce(new Error('not found'));

      const mounted = await mountComposable();

      wrapper = mounted.wrapper;
      mockStore.dispatch.mockResolvedValue(buildConfigMap());

      expect(mounted.composable.toolsRequiredAction.value).toBe(ToolsDefinitionActionType.Create);
      expect(await mounted.composable.getToolsSelector()).toBeUndefined();
    });

    it('should return undefined when no tools are defined', async() => {
      mockStore.dispatch.mockResolvedValue(buildConfigMap(mockToolsConfigData.config, []));

      const mounted = await mountComposable();

      wrapper = mounted.wrapper;
      mounted.composable.toolsRequiredAction.value = ToolsDefinitionActionType.None;

      expect(await mounted.composable.getToolsSelector()).toBeUndefined();
    });

    it('should return undefined when the ConfigMap data cannot be parsed', async() => {
      const configMap = buildConfigMap();

      mockStore.dispatch.mockResolvedValue(configMap);

      const mounted = await mountComposable();

      wrapper = mounted.wrapper;
      configMap.data.config = '{ invalid json';

      await expect(mounted.composable.getToolsSelector()).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledWith('Failed to parse UI Tools Config ConfigMap data:', expect.any(Object));
    });

    it('should return undefined and warn when the ConfigMap fetch fails', async() => {
      mockStore.dispatch.mockResolvedValue(buildConfigMap());

      const mounted = await mountComposable();

      wrapper = mounted.wrapper;
      mockStore.dispatch.mockRejectedValue(new Error('network error'));

      await expect(mounted.composable.getToolsSelector()).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledWith('Failed to fetch UI Tools Config ConfigMap:', expect.any(Object));
    });
  });

  describe('function: publishToolsDefinition', () => {
    it('should update the ConfigMap fetched on demand after it is unloaded from the store', async() => {
      const configMap = buildConfigMap(mockToolsConfigData.config, []);

      mockStore.dispatch.mockResolvedValue(configMap);

      const mounted = await mountComposable();

      wrapper = mounted.wrapper;

      const result = await mounted.composable.publishToolsDefinition();

      expect(result.success).toBe(true);
      expect(configMap.save).toHaveBeenCalled();
      expect(JSON.parse(configMap.data.config).tools.map((t: any) => t.name)).toStrictEqual(['show-yaml', 'future-tool', 'suggestions']);
      expect(mounted.composable.toolsRequiredAction.value).toBe(ToolsDefinitionActionType.None);
    });

    it('should report an unsuccessful Update when the ConfigMap cannot be fetched on demand', async() => {
      mockStore.dispatch.mockResolvedValue(buildConfigMap(mockToolsConfigData.config, []));

      const mounted = await mountComposable();

      wrapper = mounted.wrapper;
      mockStore.dispatch.mockRejectedValue(new Error('network error'));

      const result = await mounted.composable.publishToolsDefinition();

      expect(mockStore.getters['management/byId']).not.toHaveBeenCalled();
      expect(result.action).toBe(ToolsDefinitionActionType.Update);
      expect(result.success).toBe(false);
      expect(mounted.composable.toolsRequiredAction.value).toBe(ToolsDefinitionActionType.Update);
    });
  });
});
