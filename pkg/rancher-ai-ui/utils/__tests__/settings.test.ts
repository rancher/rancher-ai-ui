import fs from 'fs';
import path from 'path';
// @ts-expect-error FIXME: no type declarations for js-yaml
import jsyaml from 'js-yaml';
import IntlMessageFormat from 'intl-messageformat';
import { Settings } from '../../pages/settings/types';
import { CONFIG_MAP_SETTINGS, splitSettings, validateSettings } from '../settings';

const t = jest.fn((key: string, args?: Record<string, any>) => ({
  key,
  ...args
}) as any);

describe('validateSettings', () => {
  it('skips validation when ACTIVE_LLM is empty', () => {
    expect(validateSettings(t, { ACTIVE_LLM: '' })).toBeNull();
  });

  it('rejects unsupported providers, listing the sorted supported ones', () => {
    expect(validateSettings(t, { ACTIVE_LLM: 'Foo' })).toStrictEqual({
      key:       'aiConfig.form.save.validation.invalidProvider',
      providers: 'bedrock, gemini, generic-openai, ollama, openai',
      provider:  'Foo',
    });
  });

  it('matches the provider case-insensitively', () => {
    expect(validateSettings(t, {
      ACTIVE_LLM:     'OpenAI',
      OPENAI_API_KEY: 'key',
      OPENAI_MODEL:   'gpt-4'
    })).toBeNull();
  });

  it.each([
    ['ollama', {}, 'OLLAMA_URL and OLLAMA_MODEL', 2],
    ['openai', { OPENAI_MODEL: 'gpt-4' }, 'OPENAI_API_KEY and OPENAI_MODEL', 2],
    ['gemini', { GOOGLE_API_KEY: 'key' }, 'GOOGLE_API_KEY and GEMINI_MODEL', 2],
    ['generic-openai', { GENERIC_OPENAI_URL: 'http://llm' }, 'GENERIC_OPENAI_API_KEY, GENERIC_OPENAI_URL, and GENERIC_OPENAI_MODEL', 3],
    ['bedrock', { AWS_BEARER_TOKEN_BEDROCK: 'token' }, 'AWS_REGION and BEDROCK_MODEL', 2],
    ['bedrock', {
      AWS_REGION:    'us-east-1',
      BEDROCK_MODEL: 'model'
    }, 'AWS_BEARER_TOKEN_BEDROCK', 1],
  ])('reports missing required fields for %s', (provider, settings, fields, count) => {
    expect(validateSettings(t, {
      ACTIVE_LLM: provider,
      ...settings
    })).toStrictEqual({
      key: 'aiConfig.form.save.validation.missingFields',
      fields,
      count,
      provider,
    });
  });

  describe('with the en-us translations', () => {
    const translationsPath = path.resolve(__dirname, '../../l10n/en-us.yaml'); // eslint-disable-line no-undef
    const translations = jsyaml.load(fs.readFileSync(translationsPath, 'utf8')) as Record<string, any>;

    // Formats the messages as the shell i18n store does.
    const translate = (key: string, args?: Record<string, any>) => {
      const message = key.split('.').reduce((obj, part) => obj?.[part], translations) as unknown as string;

      return new IntlMessageFormat(message, 'en-us', undefined, { ignoreTag: true }).format(args) as string;
    };

    it.each([
      ['openai', { OPENAI_MODEL: 'gpt-4' }, "OPENAI_API_KEY and OPENAI_MODEL are required when ACTIVE_LLM is 'openai'"],
      ['bedrock', {
        AWS_REGION:    'us-east-1',
        BEDROCK_MODEL: 'model'
      }, "AWS_BEARER_TOKEN_BEDROCK is required when ACTIVE_LLM is 'bedrock'"],
    ])('renders the missing fields message with the %s provider', (provider, settings, expected) => {
      expect(validateSettings(translate, {
        ACTIVE_LLM: provider,
        ...settings
      })).toBe(expected);
    });

    it('renders the invalid provider message with the provider', () => {
      expect(validateSettings(translate, { ACTIVE_LLM: 'Foo' })).toBe('ACTIVE_LLM must be one of: bedrock, gemini, generic-openai, ollama, openai. Got: Foo');
    });
  });
});

describe('splitSettings', () => {
  const CONFIG_MAP_KEYS = [
    Settings.ACTIVE_CHATBOT,
    Settings.OLLAMA_MODEL,
    Settings.GEMINI_MODEL,
    Settings.OPENAI_MODEL,
    Settings.BEDROCK_MODEL,
    Settings.GENERIC_OPENAI_MODEL,
    Settings.PLAN_ENABLED,
    Settings.PLAN_APPROVAL_ENABLED,
  ];

  const SECRET_KEYS = [
    Settings.GOOGLE_API_KEY,
    Settings.LANGFUSE_HOST,
    Settings.LANGFUSE_PUBLIC_KEY,
    Settings.LANGFUSE_SECRET_KEY,
    Settings.OLLAMA_URL,
    Settings.OPENAI_THIRD_PARTY_URL,
    Settings.OPENAI_API_KEY,
    Settings.AWS_REGION,
    Settings.AWS_BEARER_TOKEN_BEDROCK,
    Settings.GENERIC_OPENAI_URL,
    Settings.GENERIC_OPENAI_API_KEY,
  ];

  it('assigns a destination to every setting', () => {
    expect([...CONFIG_MAP_KEYS, ...SECRET_KEYS].sort()).toStrictEqual(Object.values(Settings).sort());
    expect([...CONFIG_MAP_SETTINGS].sort()).toStrictEqual([...CONFIG_MAP_KEYS].sort());
  });

  it.each(CONFIG_MAP_KEYS)('stores %s in the ConfigMap', (key) => {
    expect(splitSettings({ [key]: 'value' })).toStrictEqual({
      configMapData: { [key]: 'value' },
      secretData:    {},
    });
  });

  it.each(SECRET_KEYS)('stores %s in the Secret', (key) => {
    expect(splitSettings({ [key]: 'value' })).toStrictEqual({
      configMapData: {},
      secretData:    { [key]: 'value' },
    });
  });

  it('splits settings between ConfigMap and Secret', () => {
    expect(splitSettings({
      ACTIVE_LLM:     'openai',
      OPENAI_MODEL:   'gpt-4',
      OPENAI_API_KEY: 'key',
    })).toStrictEqual({
      configMapData: {
        ACTIVE_LLM:   'openai',
        OPENAI_MODEL: 'gpt-4'
      },
      secretData: { OPENAI_API_KEY: 'key' },
    });
  });
});
