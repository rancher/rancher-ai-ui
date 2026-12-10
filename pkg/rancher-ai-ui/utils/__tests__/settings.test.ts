import { splitSettings, validateSettings } from '../settings';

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
});

describe('splitSettings', () => {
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
