import { LLMProvider } from '../types';
import { Settings, SettingsFormData } from '../pages/settings/types';

/**
 * Decodes the model key for a given LLM provider.
 *
 * @param llmProvider The LLM provider name.
 * @returns The decoded model key.
 */
export function decodeModelKey(llmProvider: string) {
  return `${ llmProvider.toUpperCase().replace(/-/g, '_') }_MODEL`;
}

/**
 * Settings stored in the llm-config ConfigMap (plain text); any other setting is stored in the llm-secret Secret.
 */
export const CONFIG_MAP_SETTINGS = new Set<Settings>([
  Settings.OLLAMA_MODEL,
  Settings.BEDROCK_MODEL,
  Settings.OPENAI_MODEL,
  Settings.GEMINI_MODEL,
  Settings.GENERIC_OPENAI_MODEL,
  Settings.ACTIVE_CHATBOT,
  Settings.PLAN_ENABLED,
  Settings.PLAN_APPROVAL_ENABLED,
]);

/**
 * Required settings per LLM provider. Each group is checked in order and reported separately, as in the rancher-ai-agent.
 */
const REQUIRED_SETTINGS_BY_PROVIDER: Record<string, Settings[][]> = {
  [LLMProvider.Local]:         [[Settings.OLLAMA_URL, Settings.OLLAMA_MODEL]],
  [LLMProvider.Bedrock]:       [[Settings.AWS_REGION, Settings.BEDROCK_MODEL], [Settings.AWS_BEARER_TOKEN_BEDROCK]],
  [LLMProvider.OpenAI]:        [[Settings.OPENAI_API_KEY, Settings.OPENAI_MODEL]],
  [LLMProvider.GenericOpenAI]: [[Settings.GENERIC_OPENAI_API_KEY, Settings.GENERIC_OPENAI_URL, Settings.GENERIC_OPENAI_MODEL]],
  [LLMProvider.Gemini]:        [[Settings.GOOGLE_API_KEY, Settings.GEMINI_MODEL]],
};

const AVAILABLE_LLM_PROVIDERS = Object.keys(REQUIRED_SETTINGS_BY_PROVIDER);

type TranslateFn = (key: string, args?: Record<string, any>, raw?: boolean) => string; // eslint-disable-line no-unused-vars

/**
 * Joins field names as "A", "A and B" or "A, B, and C".
 */
function joinFields(fields: string[]): string {
  if (fields.length <= 2) {
    return fields.join(' and ');
  }

  return `${ fields.slice(0, -1).join(', ') }, and ${ fields[fields.length - 1] }`;
}

/**
 * Validates the AI agent settings before saving them.
 *
 * @param t The i18n translate function.
 * @param settings The settings to validate.
 * @returns The validation error message, or null if the settings are valid.
 */
export function validateSettings(t: TranslateFn, settings: Partial<SettingsFormData>): string | null {
  const activeLlm = settings[Settings.ACTIVE_CHATBOT]?.toLowerCase();

  if (!activeLlm) {
    return null;
  }

  const requiredGroups = REQUIRED_SETTINGS_BY_PROVIDER[activeLlm];

  if (!requiredGroups) {
    return t('aiConfig.form.save.validation.invalidProvider', {
      providers: [...AVAILABLE_LLM_PROVIDERS].sort().join(', '),
      provider:  settings[Settings.ACTIVE_CHATBOT],
    }, true);
  }

  for (const group of requiredGroups) {
    if (group.some((key) => !settings[key])) {
      return t('aiConfig.form.save.validation.missingFields', {
        count:    group.length,
        fields:   joinFields(group),
        provider: activeLlm,
      }, true);
    }
  }

  return null;
}

/**
 * Splits the settings into ConfigMap and Secret entries.
 */
export function splitSettings(settings: Partial<SettingsFormData>): { configMapData: Record<string, string>, secretData: Record<string, string> } {
  const configMapData: Record<string, string> = {};
  const secretData: Record<string, string> = {};

  for (const [key, value] of Object.entries(settings) as [Settings, string | undefined][]) {
    if (value === undefined || value === null) {
      continue;
    }

    if (CONFIG_MAP_SETTINGS.has(key)) {
      configMapData[key] = String(value);
    } else {
      secretData[key] = String(value);
    }
  }

  return {
    configMapData,
    secretData
  };
}
