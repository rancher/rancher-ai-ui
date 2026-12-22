import { useExtensionManager } from '@shell/apis';
import { UIToolsConfig, UITool } from '../types';

/**
 * Dynamic component name prefix for UI tools registered by external Rancher extensions
 * (e.g. `rancher-ai-ui-tool-show-github-issues`).
 */
export const EXTERNAL_TOOL_COMPONENT_PREFIX = 'rancher-ai-ui-tool-';

export function getSafeExtensionManager(): any {
  try {
    return useExtensionManager();
  } catch {
    return null;
  }
}

export function isCustomTool(tool?: UITool | null): boolean {
  return !!tool?.metadata?.custom;
}

export function getExternalToolComponent(extensionManager: any, toolName?: string): any {
  if (!extensionManager || !toolName) {
    return null;
  }

  const componentName = `${ EXTERNAL_TOOL_COMPONENT_PREFIX }${ toolName }`;
  const registered: string[] = extensionManager.listDynamic?.('component') || [];

  if (!registered.includes(componentName)) {
    return null;
  }

  return extensionManager.getDynamic?.('component', componentName) || null;
}

/**
 * Compare two tool for differences ignoring enabled fields which are handled separately
 */
export function compareSpecTools(tool1: Record<string, any>, tool2: Record<string, any>): boolean {
  const t1 = { ...tool1 };
  const t2 = { ...tool2 };

  delete t1.enabled;
  delete t2.enabled;

  try {
    // Deep compare
    return JSON.stringify(t1, null, 0) !== JSON.stringify(t2, null, 0);
  } catch {
    return t1 !== t2;
  }
}

/**
 * Compare two spec configs for differences, ignoring enabled and systemPrompt fields which are handled separately
 */
export function compareSpecConfig(config1: Record<string, any>, config2: Record<string, any>): boolean {
  const c1 = { ...config1 };
  const c2 = { ...config2 };

  delete c1.enabled;
  delete c2.enabled;
  delete c1.systemPrompt;
  delete c2.systemPrompt;

  try {
    // Deep compare
    return JSON.stringify(c1, null, 0) !== JSON.stringify(c2, null, 0);
  } catch {
    return c1 !== c2;
  }
}

/**
 * Check if changes are detected between provided and current tools/config
 */
export function hasChanges(
  providedTools: UITool[],
  currentTools: UITool[],
  providedSpecConfig: UIToolsConfig,
  currentSpecConfig: UIToolsConfig,
): boolean {
  // Custom agent tools imported by users are managed independently from built-in ui-tools.json
  const builtInCurrentTools = currentTools.filter((t) => !isCustomTool(t));

  if (providedTools.length !== builtInCurrentTools.length) {
    return true;
  }

  if (providedTools.map((t) => t.name).sort().join(',') !== builtInCurrentTools.map((t) => t.name).sort().join(',')) {
    return true;
  }

  const providedByName = Object.fromEntries(providedTools.map((t) => [t.name, t]));
  const currentByName = Object.fromEntries(builtInCurrentTools.map((t) => [t.name, t]));

  for (const name of Object.keys(providedByName)) {
    const providedTool = providedByName[name];
    const currentTool = currentByName[name];
    const providedToolRevision = providedTool.revision || 0;
    const currentToolRevision = currentTool.revision || 0;

    if (compareSpecTools(providedTool, currentTool)) {
      return true;
    }

    if (providedToolRevision > currentToolRevision) {
      if ((providedTool.enabled ?? true) !== (currentTool.enabled ?? true)) {
        return true;
      }
    }
  }

  if (compareSpecConfig(providedSpecConfig, currentSpecConfig)) {
    return true;
  }

  if (providedSpecConfig.revision > currentSpecConfig.revision) {
    if (providedSpecConfig.systemPrompt !== currentSpecConfig.systemPrompt) {
      return true;
    }
    if (providedSpecConfig.enabled !== currentSpecConfig.enabled) {
      return true;
    }
  }

  return false;
}
