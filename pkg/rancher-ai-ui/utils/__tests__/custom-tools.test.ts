import {
  EXTERNAL_TOOL_COMPONENT_PREFIX,
  getExternalToolComponent,
  hasChanges,
  isCustomTool,
} from '../tools';
import { UITool, UIToolsConfig } from '../../types';

const baseConfig: UIToolsConfig = {
  systemPrompt: 'prompt',
  enabled:      true,
  revision:     1,
};

const builtInTool: UITool = {
  name:          'show-yaml',
  description:   'Show YAML',
  prompt:        'Show YAML',
  category:      'editor',
  revision:      1,
  enabled:       true,
  metadata:      {},
  schema:        { properties: {} },
  defaultValues: { enabled: true },
};

const customGithubTool: UITool = {
  name:          'show-github-issues',
  description:   'Show GitHub issues',
  prompt:        'Show GitHub issues',
  category:      'github',
  revision:      1,
  enabled:       true,
  metadata:      {
    custom: true,
    agent:  'GitHub'
  },
  schema:        { properties: {} },
  defaultValues: { enabled: true },
};

describe('custom agent UI tools utils', () => {
  it('identifies custom tools via metadata.custom', () => {
    expect(isCustomTool(customGithubTool)).toBe(true);
    expect(isCustomTool(builtInTool)).toBe(false);
  });

  it('ignores custom tools when checking for built-in ui-tools.json drift', () => {
    expect(hasChanges([builtInTool], [builtInTool, customGithubTool], baseConfig, baseConfig)).toBe(false);
  });

  it('resolves externally registered UI tool components by prefix', () => {
    const FakeWidget = { name: 'GitHubIssuesWidget' };
    const extensionManager = {
      listDynamic: () => [`${ EXTERNAL_TOOL_COMPONENT_PREFIX }show-github-issues`],
      getDynamic:  (_: string, name: string) => (name === `${ EXTERNAL_TOOL_COMPONENT_PREFIX }show-github-issues` ? FakeWidget : null),
    };

    expect(getExternalToolComponent(extensionManager, 'show-github-issues')).toBe(FakeWidget);
    expect(getExternalToolComponent(extensionManager, 'unknown-tool')).toBeNull();
  });
});
