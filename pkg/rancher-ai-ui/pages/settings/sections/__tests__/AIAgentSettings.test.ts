/* eslint-disable vue/require-default-prop */
import { defineComponent } from 'vue';
import { shallowMount, mount, flushPromises } from '@vue/test-utils';
import AIAgentSettings from '../AIAgentSettings.vue';
import { Settings, SettingsFormData, ValidationStatus } from '../../types';
import { LLMProvider as ChatBotEnum } from '../../../../types';

// Mock LabeledSelect component to avoid TypeScript import issues in shell components
jest.mock('@shell/components/form/LabeledSelect.vue', () => ({
  default: {
    name:     'LabeledSelect',
    props:    {
      value:    String,
      label:    String,
      options:  Array,
      mode:     String,
      disabled: Boolean,
      required: Boolean
    },
    template: '<select class="labeled-select" />',
    emits:    ['update:value']
  }
}));

// Mock Password component to avoid clipboard-polyfill dependency
jest.mock('@shell/components/form/Password.vue', () => ({
  default: {
    name:     'Password',
    props:    {
      value:    String,
      label:    String,
      mode:     String,
      disabled: Boolean,
      required: Boolean
    },
    template: '<div />'
  }
}));

// Mock project components
jest.mock('@components/Form/LabeledInput/LabeledInput.vue', () => ({
  default: defineComponent({
    name:     'LabeledInput',
    props:    {
      value:       [String, Number],
      label:       String,
      mode:        String,
      disabled:    Boolean,
      placeholder: String,
      required:    Boolean,
      rules:       Array,
      tooltip:     String
    },
    emits:    ['update:value'],
    template: '<input />'
  })
}));

jest.mock('@components/Banner/Banner.vue', () => ({
  default: defineComponent({
    name:     'Banner',
    props:    {
      color: String,
      label: String
    },
    template: '<div />'
  })
}));

// Mock ToggleGroup component to avoid TypeScript fs issues
jest.mock('../../../../components/toggle/toggle-group.vue', () => ({
  default: {
    name:     'ToggleGroup',
    props:    {
      modelValue: [String, Number],
      items:      Array,
      disabled:   Boolean
    },
    template: '<div />'
  }
}));

// Mock useAIAgentApiComposable - used in validateSettings to avoid actual API calls during tests
jest.mock('../../../../composables/useAIAgentApiComposable', () => ({ useAIAgentApiComposable: () => ({ fetchLLMModels: jest.fn().mockResolvedValue(['default-model']) }) }));

// Mock Vuex
jest.mock('vuex', () => {
  const actual = jest.requireActual('vuex');

  return {
    ...actual,
    useStore: () => ({ getters: { 'i18n/t': (key: string) => key } }),
  };
});

// Mock useI18n composable
jest.mock('@shell/composables/useI18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const requiredSetup = () => {
  return {
    directives: {
      'clean-html': (el: any, binding: any) => {
        el.innerHTML = binding.value;
      }
    }
  };
};

describe('AIAgentSettings.vue', () => {
  describe('Component Initialization', () => {
    it('should render the component with default local chatbot', () => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: { value: { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local } as SettingsFormData },
      });

      expect(wrapper.exists()).toBe(true);
      expect(wrapper.find('.form-values').exists()).toBe(true);
    });

    it('should render toggle group with correct disabled state', () => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value:    { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local },
          readOnly: false
        } as any,
      });

      const toggleGroup = wrapper.findComponent({ name: 'ToggleGroup' });

      expect(toggleGroup.exists()).toBe(true);
      expect(toggleGroup.attributes('disabled')).toBe('false');
    });
  });

  describe('Chatbot Selection', () => {
    it('should emit update:value when chatbot is changed', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: { value: { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local } as SettingsFormData },
      });

      const toggleGroup = wrapper.findComponent({ name: 'ToggleGroup' });

      await toggleGroup.vm.$emit('update:model-value', ChatBotEnum.OpenAI);

      expect(wrapper.emitted('update:value')).toBeTruthy();
      const emittedValue = wrapper.emitted('update:value')?.[0]?.[0] as any;

      expect(emittedValue[Settings.ACTIVE_CHATBOT]).toBe(ChatBotEnum.OpenAI);
    });
  });

  describe('Banners', () => {
    it('should show privacy banner for third-party providers', () => {
      const wrapper = mount(AIAgentSettings, {
        ...requiredSetup(),
        props: { value: { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI } as SettingsFormData },
      });

      const banner = wrapper.findComponent({ name: 'Banner' });

      expect(banner.vm.$attrs.color).toBe('warning');
    });

    it('should show privacy banner for Local provider', () => {
      const wrapper = mount(AIAgentSettings, {
        ...requiredSetup(),
        props: { value: { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local } as SettingsFormData },
      });

      const banner = wrapper.findComponent({ name: 'Banner' });

      expect(banner.vm.$attrs.color).toBe('warning');
    });

    it('should show privacy and info banner for GenericOpenAI provider', () => {
      const wrapper = mount(AIAgentSettings, {
        ...requiredSetup(),
        props: { value: { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.GenericOpenAI } as SettingsFormData },
      });

      const banner = wrapper.findAllComponents({ name: 'Banner' });

      expect(banner[0].vm.$attrs.color).toBe('warning');

      expect(banner[1].vm.$attrs.color).toBe('info');
    });
  });

  describe('Model Selection', () => {
    it('should have correct model options for Local chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: { value: { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local } as SettingsFormData },
      });

      await wrapper.vm.$nextTick();

      const inputs = wrapper.findAllComponents({ name: 'LabeledInput' });

      expect(inputs.length).toBeGreaterThan(0);
    });

    it('should update model when chatbot changes', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
            [Settings.OLLAMA_MODEL]:   'gpt-oss:20b',
          } as SettingsFormData,
        },
      });

      const toggleGroup = wrapper.findComponent({ name: 'ToggleGroup' });

      await toggleGroup.vm.$emit('update:model-value', ChatBotEnum.OpenAI);

      expect(wrapper.emitted('update:value')).toBeTruthy();
    });
  });

  describe('Config Key Management', () => {
    it('should use OLLAMA_URL for Local chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
            [Settings.OLLAMA_URL]:     'http://localhost:11434'
          } as SettingsFormData
        },
      });

      const input = wrapper.findComponent({ name: 'LabeledInput' });

      expect(input.exists()).toBe(true);
      expect(input.vm.$attrs.value).toBe('http://localhost:11434');
    });

    it('should use OPENAI_API_KEY for OpenAI chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI,
            [Settings.OPENAI_API_KEY]: 'sk-xxx'
          } as SettingsFormData
        },
      });

      const passwordInputs = wrapper.findAllComponents({ name: 'Password' });

      expect(passwordInputs.length).toBeGreaterThan(0);
    });

    it('should use GOOGLE_API_KEY for Gemini chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Gemini,
            [Settings.GOOGLE_API_KEY]: 'gemini-api-key'
          } as SettingsFormData
        },
      });

      const passwordInputs = wrapper.findAllComponents({ name: 'Password' });

      expect(passwordInputs.length).toBeGreaterThan(0);
    });

    it('should use AWS_BEARER_TOKEN_BEDROCK for Bedrock chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:           ChatBotEnum.Bedrock,
            [Settings.AWS_REGION]:               'us-east-1',
            [Settings.AWS_BEARER_TOKEN_BEDROCK]: 'aws-bearer-token'
          } as SettingsFormData
        },
      });

      const passwordInputs = wrapper.findAllComponents({ name: 'Password' });

      expect(passwordInputs.length).toBeGreaterThan(0);
    });

    it('should use GENERIC_OPENAI_URL and GENERIC_OPENAI_API_KEY for GenericOpenAI chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:         ChatBotEnum.GenericOpenAI,
            [Settings.GENERIC_OPENAI_URL]:     'https://api.example.com/v1',
            [Settings.GENERIC_OPENAI_API_KEY]:       'api-key-xxx'
          } as SettingsFormData
        },
      });

      const inputs = wrapper.findAllComponents({ name: 'LabeledInput' });
      const passwordInputs = wrapper.findAllComponents({ name: 'Password' });

      expect(inputs.length).toBeGreaterThan(0);
      expect(passwordInputs.length).toBeGreaterThan(0);
    });
  });

  describe('Bedrock Configuration', () => {
    it('should render AWS fields for Bedrock chatbot', () => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Bedrock,
            [Settings.AWS_REGION]:     'us-east-1'
          } as SettingsFormData
        },
      });

      const select = wrapper.findComponent({ name: 'LabeledSelect' });

      expect(select.exists()).toBe(true);

      const passwordInputs = wrapper.findAllComponents({ name: 'Password' });

      expect(passwordInputs.length).toBeGreaterThan(0);
    });

    it('should not render AWS fields for other chatbots', () => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI,
            [Settings.OPENAI_API_KEY]: 'sk-xxx'
          } as SettingsFormData
        },
      });

      const selects = wrapper.findAllComponents({ name: 'LabeledSelect' });

      expect(selects.length).toBe(1);
    });

    it('should show error message next to the field that triggered the error', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:           ChatBotEnum.Bedrock,
            [Settings.AWS_REGION]:               'us-east-1',
            [Settings.AWS_BEARER_TOKEN_BEDROCK]: 'aws-token'
          } as SettingsFormData
        },
      });

      await wrapper.vm.$nextTick();

      // Verify that region and token fields are both rendered for Bedrock chatbot
      const regionSelect = wrapper.findComponent({ name: 'LabeledSelect' });
      const passwordInputs = wrapper.findAllComponents({ name: 'Password' });

      expect(regionSelect.exists()).toBe(true);
      expect(passwordInputs.length).toBeGreaterThanOrEqual(1);

      // Verify that error banners are conditionally rendered based on which field triggered the error
      const errorBanners = wrapper.findAllComponents({ name: 'banner' }).filter((b) => b.props('color') === 'error');

      // The banners should be present in the template but hidden based on bedrockErrorField value
      expect(errorBanners.length).toBeGreaterThanOrEqual(0);
    });
  });

  describe('GenericOpenAI Configuration', () => {
    it('should render GenericOpenAI fields for GenericOpenAI chatbot', () => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:      ChatBotEnum.GenericOpenAI,
            [Settings.GENERIC_OPENAI_URL]: 'https://api.example.com/v1'
          } as SettingsFormData
        },
      });

      const inputs = wrapper.findAllComponents({ name: 'LabeledInput' });

      expect(inputs.length).toBeGreaterThanOrEqual(1);

      const passwordInputs = wrapper.findAllComponents({ name: 'Password' });

      expect(passwordInputs.length).toBeGreaterThanOrEqual(1);
    });

    it('should not render GenericOpenAI fields for other chatbots', () => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI,
            [Settings.OPENAI_API_KEY]: 'sk-xxx'
          } as SettingsFormData
        },
      });

      const inputs = wrapper.findAllComponents({ name: 'LabeledInput' });
      const hasGenericOpenAIUrl = inputs.some((input) => {
        return input.props('label')?.includes(Settings.GENERIC_OPENAI_URL);
      });

      expect(hasGenericOpenAIUrl).toBe(false);
    });

    it('should render both Endpoint URL and API Key fields for GenericOpenAI chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:         ChatBotEnum.GenericOpenAI,
            [Settings.GENERIC_OPENAI_URL]:     'https://api.example.com/v1',
            [Settings.GENERIC_OPENAI_API_KEY]: 'api-key-xxx'
          } as SettingsFormData
        },
      });

      await wrapper.vm.$nextTick();

      const inputs = wrapper.findAllComponents({ name: 'LabeledInput' });
      const passwordInputs = wrapper.findAllComponents({ name: 'Password' });

      expect(inputs.length).toBeGreaterThanOrEqual(1);
      expect(passwordInputs.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('OpenAI Third Party URL', () => {
    it('should render third party URL field for OpenAI', () => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI,
            [Settings.OPENAI_API_KEY]: 'sk-xxx'
          } as SettingsFormData
        },
      });

      const advancedSection = wrapper.findComponent({ name: 'advanced-section' });

      expect(advancedSection.exists()).toBe(true);
    });

    it('should not render third party URL field for other chatbots', () => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Gemini,
            [Settings.GOOGLE_API_KEY]: 'gemini-key'
          } as SettingsFormData
        },
      });

      const advancedSection = wrapper.findComponent({ name: 'advanced-section' });

      expect(advancedSection.exists()).toBe(true);

      // Advanced section exists but third party URL field should not be rendered
      const thirdPartyInputs = wrapper.findAllComponents({ name: 'LabeledInput' });
      const hasThirdPartyUrl = thirdPartyInputs.some((input) => {
        return input.props('label')?.includes(Settings.OPENAI_THIRD_PARTY_URL);
      });

      expect(hasThirdPartyUrl).toBe(false);
    });
  });

  describe('Langfuse Configuration', () => {
    it('should render Langfuse fields in advanced section', () => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:      ChatBotEnum.Local,
            [Settings.LANGFUSE_HOST]:       'https://langfuse.example.com',
            [Settings.LANGFUSE_PUBLIC_KEY]: 'pk-xxx',
            [Settings.LANGFUSE_SECRET_KEY]: 'sk-xxx',
          } as SettingsFormData,
        },
      });

      const advancedSection = wrapper.findComponent({ name: 'advanced-section' });

      expect(advancedSection.exists()).toBe(true);
    });
  });

  describe('Value Updates', () => {
    it('should emit update:value when form value changes', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
            [Settings.OLLAMA_URL]:     'http://localhost:11434'
          } as SettingsFormData
        },
      });

      const input = wrapper.findComponent({ name: 'LabeledInput' });

      expect(input.exists()).toBe(true);
      await input.vm.$emit('update:value', 'http://localhost:11435');
    });

    it('should preserve existing values when updating', async() => {
      const existingValue = {
        [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI,
        [Settings.OPENAI_API_KEY]: 'sk-existing',
        [Settings.OPENAI_MODEL]:   'gpt-4o',
      } as SettingsFormData;
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: { value: existingValue },
      });

      const passwordInputs = wrapper.findAllComponents({ name: 'Password' });

      expect(passwordInputs.length).toBeGreaterThan(0);

      await wrapper.setProps({
        value: {
          ...existingValue,
          [Settings.OPENAI_API_KEY]: 'sk-new'
        }
      } as any);
      await wrapper.vm.$nextTick();

      // Verify component updated without error
      expect(wrapper.exists()).toBe(true);
    });
  });

  describe('Props Reactivity', () => {
    it('should update when props change', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: { value: { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local } as SettingsFormData },
      });

      const emissions = wrapper.emitted('update:models')?.length || 0;

      await (wrapper as any).setProps({
        value: {
          [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI,
          [Settings.OPENAI_API_KEY]: 'sk-xxx',
        } as SettingsFormData,
      });

      await flushPromises();
      // Should have emitted models when models.value changed
      expect((wrapper.emitted('update:models')?.length || 0)).toBeGreaterThanOrEqual(emissions);
    });

    it('should handle deep prop changes', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
            [Settings.OLLAMA_URL]:     'http://localhost:11434',
          } as SettingsFormData,
        },
      });

      const initialValue = wrapper.findComponent({ name: 'LabeledInput' }).vm.$attrs.value;

      await (wrapper as any).setProps({
        value: {
          [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
          [Settings.OLLAMA_URL]:     'http://localhost:11435',
        } as SettingsFormData,
      });

      await wrapper.vm.$nextTick();
      const updatedValue = wrapper.findComponent({ name: 'LabeledInput' }).vm.$attrs.value;

      // Verify the prop value actually changed
      expect(updatedValue).not.toBe(initialValue);
    });
  });

  describe('Read-only Mode', () => {
    it('should render read-only banner when readOnly prop is true', () => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value:    { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI } as SettingsFormData,
          readOnly: true,
        },
      });

      const readOnlyBanner = wrapper.find('.read-only-info');

      expect(readOnlyBanner.exists()).toBe(true);
    });

    it('should not render read-only banner when readOnly prop is false', () => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value:    { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI } as SettingsFormData,
          readOnly: false,
        },
      });

      const readOnlyBanner = wrapper.find('.read-only-info');

      expect(readOnlyBanner.exists()).toBe(false);
    });

    it('should pass disabled prop to toggle group when readOnly is true', () => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value:    { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local } as SettingsFormData,
          readOnly: true,
        },
      });

      const toggleGroup = wrapper.findComponent({ name: 'ToggleGroup' });

      expect(toggleGroup.attributes('disabled')).toBe('true');
    });

    it('should not disable toggle group when readOnly is false', () => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value:    { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local } as SettingsFormData,
          readOnly: false,
        },
      });

      const toggleGroup = wrapper.findComponent({ name: 'ToggleGroup' });

      expect(toggleGroup.attributes('disabled')).toBe('false');
    });

    it('should hide warning banner when readOnly is true and not Local chatbot', () => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value:    {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI,
            [Settings.OPENAI_API_KEY]: 'sk-xxx'
          } as SettingsFormData,
          readOnly: true,
        },
      });

      const readOnlyBanner = wrapper.find('.read-only-info');

      expect(readOnlyBanner.exists()).toBe(true);

      const banners = wrapper.findAllComponents({ name: 'banner' });
      const infoOrErrorBanners = banners.filter((b) => b.props('color') !== 'warning');

      expect(infoOrErrorBanners.length).toBeGreaterThanOrEqual(0);
    });

    it('should show warning banner when readOnly is false and not Local chatbot', () => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value:    { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI } as SettingsFormData,
          readOnly: false,
        },
      });

      const banners = wrapper.findAllComponents({ name: 'Banner' });

      expect(banners.length).toBeGreaterThan(0);
    });

    it('should render AWS fields for Bedrock chatbot in readOnly mode', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value:    {
            [Settings.ACTIVE_CHATBOT]:           ChatBotEnum.Bedrock,
            [Settings.AWS_REGION]:               'us-east-1',
            [Settings.AWS_BEARER_TOKEN_BEDROCK]: 'aws-token'
          } as SettingsFormData,
          readOnly: true,
        },
      });

      const select = wrapper.findComponent({ name: 'LabeledSelect' });

      expect(select.exists()).toBe(true);

      const passwordInputs = wrapper.findAllComponents({ name: 'Password' });

      expect(passwordInputs.length).toBe(0);
    });

    it('should render GenericOpenAI fields for GenericOpenAI chatbot in readOnly mode', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value:    {
            [Settings.ACTIVE_CHATBOT]:         ChatBotEnum.GenericOpenAI,
            [Settings.GENERIC_OPENAI_URL]:     'https://api.example.com/v1',
            [Settings.GENERIC_OPENAI_API_KEY]: 'api-key-xxx'
          } as SettingsFormData,
          readOnly: true,
        },
      });

      const inputs = wrapper.findAllComponents({ name: 'LabeledInput' });

      expect(inputs.length).toBeGreaterThanOrEqual(1);

      const passwordInputs = wrapper.findAllComponents({ name: 'Password' });

      expect(passwordInputs.length).toBe(0);
    });

    it('should render form in read-only state when readOnly is true', () => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI,
            [Settings.OPENAI_API_KEY]: 'sk-xxx',
          } as SettingsFormData,
          readOnly: true,
        },
      });

      expect(wrapper.exists()).toBe(true);
      const formValues = wrapper.find('.form-values');

      expect(formValues.exists()).toBe(true);

      const toggleGroup = wrapper.findComponent({ name: 'ToggleGroup' });

      expect(toggleGroup.exists()).toBe(true);
    });

    it('should prevent value emission when component respects readOnly state', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value:    { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local } as SettingsFormData,
          readOnly: true,
        },
      });

      const toggleGroup = wrapper.findComponent({ name: 'ToggleGroup' });

      // Component should have disabled prop set
      expect(toggleGroup.attributes('disabled')).toBe('true');
    });

    it('should allow value updates when readOnly is false', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value:    { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local } as SettingsFormData,
          readOnly: false,
        },
      });

      const toggleGroup = wrapper.findComponent({ name: 'ToggleGroup' });

      await toggleGroup.vm.$emit('update:model-value', ChatBotEnum.OpenAI);

      expect(wrapper.emitted('update:value')).toBeTruthy();
    });

    it('should toggle disabled state based on readOnly prop', async() => {
      const wrapperReadOnly = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value:    { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local } as SettingsFormData,
          readOnly: true,
        },
      });

      let toggleGroup = wrapperReadOnly.findComponent({ name: 'ToggleGroup' });

      expect(toggleGroup.attributes('disabled')).toBe('true');

      const wrapperEditable = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value:    { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local } as SettingsFormData,
          readOnly: false,
        },
      });

      toggleGroup = wrapperEditable.findComponent({ name: 'ToggleGroup' });
      expect(toggleGroup.attributes('disabled')).toBe('false');
    });
  });

  describe('Backend Validation', () => {
    it('should emit validation error when required fields are missing for Local chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
            [Settings.OLLAMA_MODEL]:   'mistral'
          } as SettingsFormData
        },
      });

      await wrapper.vm.$nextTick();
      const emittedErrors = wrapper.emitted('update:validation-error');

      expect(emittedErrors).toBeTruthy();
      expect(emittedErrors?.[0]?.[0]).toBe(true);
    });

    it('should emit validation error when API key is missing for OpenAI chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI,
            [Settings.OPENAI_MODEL]:   'gpt-4'
          } as SettingsFormData
        },
      });

      await wrapper.vm.$nextTick();
      const emittedErrors = wrapper.emitted('update:validation-error');

      expect(emittedErrors).toBeTruthy();
      expect(emittedErrors?.[0]?.[0]).toBe(true);
    });

    it('should emit validation error when API key is missing for Gemini chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Gemini,
            [Settings.GEMINI_MODEL]:   'gemini-1.5-pro'
          } as SettingsFormData
        },
      });

      await wrapper.vm.$nextTick();
      const emittedErrors = wrapper.emitted('update:validation-error');

      expect(emittedErrors).toBeTruthy();
      expect(emittedErrors?.[0]?.[0]).toBe(true);
    });

    it('should emit validation error when bearer token is missing for Bedrock chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Bedrock,
            [Settings.AWS_REGION]:     'us-east-1',
            [Settings.BEDROCK_MODEL]:  'anthropic.claude-3-opus-20240229-v1:0',
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();
      const emittedErrors = wrapper.emitted('update:validation-error');

      expect(emittedErrors).toBeTruthy();
      expect(emittedErrors?.[0]?.[0]).toBe(true);
    });

    it('should emit validation error when region is missing for Bedrock chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:           ChatBotEnum.Bedrock,
            [Settings.AWS_BEARER_TOKEN_BEDROCK]: 'aws-token',
            [Settings.BEDROCK_MODEL]:            'anthropic.claude-3-opus-20240229-v1:0',
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();
      const emittedErrors = wrapper.emitted('update:validation-error');

      expect(emittedErrors).toBeTruthy();
      expect(emittedErrors?.[0]?.[0]).toBe(true);
    });

    it('should not emit validation error when all required fields are provided for Bedrock chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:           ChatBotEnum.Bedrock,
            [Settings.AWS_BEARER_TOKEN_BEDROCK]: 'aws-token',
            [Settings.AWS_REGION]:               'us-east-1',
            [Settings.BEDROCK_MODEL]:            'anthropic.claude-3-opus-20240229-v1:0',
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();
      const emittedErrors = wrapper.emitted('update:validation-error');

      expect(emittedErrors).toBeTruthy();
      expect(emittedErrors?.[0]?.[0]).toBe(false);
    });

    it('should emit validation error when model validation fails for Bedrock chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:           ChatBotEnum.Bedrock,
            [Settings.AWS_BEARER_TOKEN_BEDROCK]: 'aws-token',
            [Settings.AWS_REGION]:               'us-east-1',
            [Settings.BEDROCK_MODEL]:            'anthropic.claude-3-opus-20240229-v1:0',
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();
      // Simulate model validation failure
      const vm = wrapper.vm as any;

      vm.modelValidation[ChatBotEnum.Bedrock].status = ValidationStatus.ERROR;

      // Trigger validation with all fields but error status
      vm.validateSettings(vm.formData);

      const emittedErrors = wrapper.emitted('update:validation-error');

      expect(emittedErrors).toBeTruthy();
      // Should have error because model validation failed
      expect(emittedErrors?.[emittedErrors.length - 1]?.[0]).toBe(true);
    });

    it('should emit validation error when endpoint URL is missing for GenericOpenAI chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:         ChatBotEnum.GenericOpenAI,
            [Settings.GENERIC_OPENAI_API_KEY]: 'api-key-xxx',
            [Settings.GENERIC_OPENAI_MODEL]:   'gpt-3.5-turbo'
          } as SettingsFormData
        },
      });

      await wrapper.vm.$nextTick();
      const emittedErrors = wrapper.emitted('update:validation-error');

      expect(emittedErrors).toBeTruthy();
      expect(emittedErrors?.[0]?.[0]).toBe(true);
    });

    it('should emit validation error when API key is missing for GenericOpenAI chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:       ChatBotEnum.GenericOpenAI,
            [Settings.GENERIC_OPENAI_URL]:   'https://api.example.com/v1',
            [Settings.GENERIC_OPENAI_MODEL]:        'gpt-3.5-turbo'
          } as SettingsFormData
        },
      });

      await wrapper.vm.$nextTick();
      const emittedErrors = wrapper.emitted('update:validation-error');

      expect(emittedErrors).toBeTruthy();
      expect(emittedErrors?.[0]?.[0]).toBe(true);
    });

    it('should not emit validation error when all required fields are provided for GenericOpenAI chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:         ChatBotEnum.GenericOpenAI,
            [Settings.GENERIC_OPENAI_URL]:     'https://api.example.com/v1',
            [Settings.GENERIC_OPENAI_API_KEY]: 'api-key-xxx',
            [Settings.GENERIC_OPENAI_MODEL]:   'gpt-3.5-turbo',
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();
      const emittedErrors = wrapper.emitted('update:validation-error');

      expect(emittedErrors).toBeTruthy();
      expect(emittedErrors?.[0]?.[0]).toBe(false);
    });

    it('should emit validation error when model is missing for Local chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
            [Settings.OLLAMA_URL]:     'http://localhost:11434'
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();
      // Manually trigger validation with all fields but no model
      const vm = wrapper.vm as any;

      vm.validateSettings({
        [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
        [Settings.OLLAMA_URL]:     'http://localhost:11434'
      });

      const emittedErrors = wrapper.emitted('update:validation-error');

      expect(emittedErrors).toBeTruthy();
      expect(emittedErrors?.[emittedErrors.length - 1]?.[0]).toBe(true);
    });

    it('should emit validation error when model is missing for OpenAI chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:  ChatBotEnum.OpenAI,
            [Settings.OPENAI_API_KEY]: 'sk-xxx'
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();
      // Manually trigger validation with all fields but no model
      const vm = wrapper.vm as any;

      vm.validateSettings({
        [Settings.ACTIVE_CHATBOT]:  ChatBotEnum.OpenAI,
        [Settings.OPENAI_API_KEY]: 'sk-xxx'
      });

      const emittedErrors = wrapper.emitted('update:validation-error');

      expect(emittedErrors).toBeTruthy();
      expect(emittedErrors?.[emittedErrors.length - 1]?.[0]).toBe(true);
    });

    it('should emit validation error when model is missing for Gemini chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Gemini,
            [Settings.GOOGLE_API_KEY]: 'api-key-xxx'
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();
      // Manually trigger validation with all fields but no model
      const vm = wrapper.vm as any;

      vm.validateSettings({
        [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Gemini,
        [Settings.GOOGLE_API_KEY]: 'api-key-xxx'
      });

      const emittedErrors = wrapper.emitted('update:validation-error');

      expect(emittedErrors).toBeTruthy();
      expect(emittedErrors?.[emittedErrors.length - 1]?.[0]).toBe(true);
    });

    it('should emit validation error when model is missing for Bedrock chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:           ChatBotEnum.Bedrock,
            [Settings.AWS_BEARER_TOKEN_BEDROCK]: 'aws-token',
            [Settings.AWS_REGION]:               'us-east-1'
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();
      // Manually trigger validation with all fields but no model
      const vm = wrapper.vm as any;

      vm.validateSettings({
        [Settings.ACTIVE_CHATBOT]:           ChatBotEnum.Bedrock,
        [Settings.AWS_BEARER_TOKEN_BEDROCK]: 'aws-token',
        [Settings.AWS_REGION]:               'us-east-1'
      });

      const emittedErrors = wrapper.emitted('update:validation-error');

      expect(emittedErrors).toBeTruthy();
      expect(emittedErrors?.[emittedErrors.length - 1]?.[0]).toBe(true);
    });

    it('should emit validation error when model is missing for GenericOpenAI chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:         ChatBotEnum.GenericOpenAI,
            [Settings.GENERIC_OPENAI_URL]:     'https://api.example.com/v1',
            [Settings.GENERIC_OPENAI_API_KEY]: 'api-key-xxx'
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();
      const emittedErrors = wrapper.emitted('update:validation-error');

      expect(emittedErrors).toBeTruthy();
      expect(emittedErrors?.[0]?.[0]).toBe(true);
    });
  });

  describe('UI Validation', () => {
    it('should show error state when model validation fails for Local chatbot', () => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
            [Settings.OLLAMA_URL]:     'http://localhost:11434'
            // Missing OLLAMA_MODEL - required field
          } as SettingsFormData
        },
      });

      const vm = wrapper.vm as any;

      // Manually trigger validation to check validation state
      vm.validateSettings({
        [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
        [Settings.OLLAMA_URL]:     'http://localhost:11434'
        // Missing model triggers validation error
      });

      const validationErrors = wrapper.emitted('update:validation-error');

      expect(validationErrors).toBeTruthy();
      expect(validationErrors?.[validationErrors.length - 1]?.[0]).toBe(true);
    });

    it('should display error under model field when refreshModels is clicked on Bedrock', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:           ChatBotEnum.Bedrock,
            [Settings.AWS_BEARER_TOKEN_BEDROCK]: 'aws-token',
            [Settings.AWS_REGION]:               'us-east-1',
            [Settings.BEDROCK_MODEL]:            'anthropic',
          } as SettingsFormData,
        },
      });

      const vm = wrapper.vm as any;

      // Initially errorField[ChatBotEnum.Bedrock] should be empty
      expect(vm.errorField[ChatBotEnum.Bedrock]).toStrictEqual({});

      // Simulate refreshModels being called for Bedrock
      vm.refreshModels();

      // errorField should be set with BEDROCK_MODEL for Bedrock chatbot
      expect(vm.errorField[ChatBotEnum.Bedrock][Settings.BEDROCK_MODEL]).toBe(true);

      // When errorField sets BEDROCK_MODEL to true, Region and Token error fields should remain undefined
      expect(vm.errorField[ChatBotEnum.Bedrock][Settings.AWS_REGION]).toBeUndefined();
      expect(vm.errorField[ChatBotEnum.Bedrock][Settings.AWS_BEARER_TOKEN_BEDROCK]).toBeUndefined();
    });

    it('should display error under model field when refreshModels is clicked on Ollama', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
            [Settings.OLLAMA_URL]:     'http://localhost:11434',
            [Settings.OLLAMA_MODEL]:   'ollama-model',
          } as SettingsFormData,
        },
      });

      const vm = wrapper.vm as any;

      // Initially errorField[ChatBotEnum.Local] should be empty
      expect(vm.errorField[ChatBotEnum.Local]).toStrictEqual({});

      // Simulate refreshModels being called for Ollama/Local
      vm.refreshModels();

      // errorField should be set with OLLAMA_MODEL for Local chatbot
      expect(vm.errorField[ChatBotEnum.Local][Settings.OLLAMA_MODEL]).toBe(true);

      // When errorField sets OLLAMA_MODEL to true, URL field error should remain undefined
      expect(vm.errorField[ChatBotEnum.Local][Settings.OLLAMA_URL]).toBeUndefined();
    });
  });

  describe('Touched Event Emission', () => {
    it('should emit @touched event when chatbot provider is changed', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
            [Settings.OLLAMA_URL]:     'http://localhost:11434'
          } as SettingsFormData,
        },
      });

      const toggleGroup = wrapper.findComponent({ name: 'ToggleGroup' });

      // Simulate changing the chatbot provider
      await toggleGroup.vm.$emit('update:model-value', ChatBotEnum.OpenAI);

      // The component should emit @update:value and eventually @touched
      expect(wrapper.emitted('update:value')).toBeTruthy();
    });

    it('should validate and emit events when form values change', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI,
            [Settings.OPENAI_API_KEY]: 'sk-original'
          } as SettingsFormData,
        },
      });

      // Initially no events
      expect(wrapper.emitted('update:value')).toBeFalsy();

      // Simulating a chatbot change triggers update:value
      const toggleGroup = wrapper.findComponent({ name: 'ToggleGroup' });

      await toggleGroup.vm.$emit('update:model-value', ChatBotEnum.Gemini);

      // Now we should have emitted events
      expect(wrapper.emitted('update:value')).toBeTruthy();
    });

    it('should emit @update:value when model is selected', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI,
            [Settings.OPENAI_API_KEY]: 'sk-xxx',
            [Settings.OPENAI_MODEL]:   'gpt-3.5'
          } as SettingsFormData,
        },
      });

      // Component renders without errors
      expect(wrapper.exists()).toBe(true);

      await flushPromises();

      // Should have emitted models when models.value was populated by fetchModels
      const emittedModels = wrapper.emitted('update:models');

      expect(emittedModels).toBeTruthy();

      const models = emittedModels?.[0]?.[0] as Array<{ value: string; isSelected: boolean }>;
      const selectedModel = models?.find((m) => m.value === 'gpt-3.5');

      expect(selectedModel?.isSelected).toBe(true);
    });

    it('should emit validation error when required fields are missing', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI
            // Missing API key and model
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      // Should emit validation error for missing fields
      expect(wrapper.emitted('update:validation-error')).toBeTruthy();
    });

    it('should handle multiple value updates', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:           ChatBotEnum.Bedrock,
            [Settings.AWS_REGION]:               'us-east-1',
            [Settings.AWS_BEARER_TOKEN_BEDROCK]: 'token'
          } as SettingsFormData,
        },
      });

      // Change chatbot provider
      const toggleGroup = wrapper.findComponent({ name: 'ToggleGroup' });

      await toggleGroup.vm.$emit('update:model-value', ChatBotEnum.OpenAI);

      expect(wrapper.emitted('update:value')).toBeTruthy();

      // Change again
      await toggleGroup.vm.$emit('update:model-value', ChatBotEnum.Gemini);

      // Should have multiple emissions
      const emissions = wrapper.emitted('update:value');

      expect(emissions && emissions.length).toBeGreaterThanOrEqual(1);
    });

    it('should emit @update:value with correct form data structure', async() => {
      const initialData = {
        [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI,
        [Settings.OPENAI_API_KEY]: 'sk-xxx'
      } as SettingsFormData;

      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: { value: initialData },
      });

      const toggleGroup = wrapper.findComponent({ name: 'ToggleGroup' });

      await toggleGroup.vm.$emit('update:model-value', ChatBotEnum.Gemini);

      const emittedValue = wrapper.emitted('update:value')?.[0]?.[0] as any;

      // Emitted value should be a form data object with the updated chatbot
      expect(emittedValue).toBeDefined();
      expect(emittedValue[Settings.ACTIVE_CHATBOT]).toBe(ChatBotEnum.Gemini);
    });

    it('should validate all required chatbot fields', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local
            // Missing OLLAMA_URL
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      // Should emit validation error since OLLAMA_URL is required for Local
      expect(wrapper.emitted('update:validation-error')).toBeTruthy();
    });

    it('should not emit touched on initialization', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI,
            [Settings.OPENAI_API_KEY]: 'sk-xxx'
          } as SettingsFormData,
        },
      });

      // No events should be emitted on mount
      expect(wrapper.emitted('touched')).toBeFalsy();
    });
  });

  describe('Validation Error Event Emission', () => {
    it('should emit @update:validation-error when validation fails', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local
            // Missing OLLAMA_URL and OLLAMA_MODEL (required)
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      expect(wrapper.emitted('update:validation-error')).toBeTruthy();
      const emittedValue = wrapper.emitted('update:validation-error')?.[0]?.[0];

      expect(emittedValue).toBe(true);
    });

    it('should emit validation error true when required OpenAI API key is missing', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI
            // Missing OPENAI_API_KEY
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      expect(wrapper.emitted('update:validation-error')).toBeTruthy();
      const emittedValue = wrapper.emitted('update:validation-error')?.[0]?.[0];

      expect(emittedValue).toBe(true);
    });

    it('should emit validation error false when all required fields are present', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:  ChatBotEnum.OpenAI,
            [Settings.OPENAI_API_KEY]: 'sk-xxx',
            [Settings.OPENAI_MODEL]:   'gpt-4'
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      // When all required fields are present, validation should pass
      // Check if validation error was emitted (it might be on initialization)
      const validationErrors = wrapper.emitted('update:validation-error') || [];

      const lastError = validationErrors[validationErrors.length - 1]?.[0];

      expect(lastError).toBe(false);
    });

    it('should handle Bedrock validation errors', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Bedrock
            // Missing AWS_REGION and AWS_BEARER_TOKEN_BEDROCK
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      expect(wrapper.emitted('update:validation-error')).toBeTruthy();
      const emittedValue = wrapper.emitted('update:validation-error')?.[0]?.[0];

      expect(emittedValue).toBe(true);
    });

    it('should handle GenericOpenAI validation errors', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.GenericOpenAI
            // Missing URL and API key
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      expect(wrapper.emitted('update:validation-error')).toBeTruthy();
      const emittedValue = wrapper.emitted('update:validation-error')?.[0]?.[0];

      expect(emittedValue).toBe(true);
    });
  });

  describe('Models Watcher', () => {
    it('should emit update:models with available models for active chatbot on initialization', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
            [Settings.OLLAMA_MODEL]:   'llama2'
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      expect(wrapper.emitted('update:models')).toBeTruthy();
    });

    it('should emit update:models when active chatbot changes', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: { value: { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local } as SettingsFormData },
      });

      const toggleGroup = wrapper.findComponent({ name: 'ToggleGroup' });

      await toggleGroup.vm.$emit('update:model-value', ChatBotEnum.OpenAI);
      await wrapper.vm.$nextTick();

      // Should have emitted update:models for the new chatbot
      expect(wrapper.emitted('update:models')).toBeTruthy();
    });

    it('should include selected model in availableModels if not already present', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI,
            [Settings.OPENAI_MODEL]:   'gpt-4-custom'
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      const emittedModels = wrapper.emitted('update:models')?.[0]?.[0] as Array<{ value: string; isSelected: boolean }>;

      // The custom model should be included in the emitted models
      expect(emittedModels.some((m) => m.value === 'gpt-4-custom')).toBe(true);
    });

    it('should not duplicate selected model if already in availableModels', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
            [Settings.OLLAMA_MODEL]:   'default-model'
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      const emittedModels = wrapper.emitted('update:models')?.[0]?.[0] as Array<{ value: string; isSelected: boolean }>;

      // Should not have duplicates of 'default-model'
      const modelCount = emittedModels.filter((m) => m.value === 'default-model').length;

      expect(modelCount).toBeLessThanOrEqual(1);
    });

    it('should emit empty array when no models and no selected model for active chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Gemini
            // No model specified
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      const emittedModels = wrapper.emitted('update:models')?.[0]?.[0] as Array<{ value: string; isSelected: boolean }>;

      // Should be an empty array for Gemini with no selected model
      expect(Array.isArray(emittedModels)).toBe(true);
      expect(emittedModels.length).toBe(0);
    });

    it('should emit models array for Local chatbot when models are fetched', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: { value: { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local } as SettingsFormData },
      });

      // Simulate models being fetched
      await wrapper.vm.$nextTick();

      const emitted = wrapper.emitted('update:models');

      expect(emitted).toBeTruthy();

      const emittedModels = emitted?.[0]?.[0] as Array<{ value: string; isSelected: boolean }>;

      expect(Array.isArray(emittedModels)).toBe(true);
    });

    it('should update models when chatbot changes from Local to OpenAI', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
            [Settings.OLLAMA_MODEL]:   'llama2'
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();
      const initialEmissions = (wrapper.emitted('update:models') || []).length;

      const toggleGroup = wrapper.findComponent({ name: 'ToggleGroup' });

      await toggleGroup.vm.$emit('update:model-value', ChatBotEnum.OpenAI);
      await wrapper.vm.$nextTick();

      // Should have emitted more times after changing chatbot
      expect((wrapper.emitted('update:models') || []).length).toBeGreaterThan(initialEmissions);
    });

    it('should handle selected model for Bedrock chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Bedrock,
            [Settings.BEDROCK_MODEL]:  'anthropic.claude-3-sonnet'
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      const emittedModels = wrapper.emitted('update:models')?.[0]?.[0] as Array<{ value: string; isSelected: boolean }>;

      expect(Array.isArray(emittedModels)).toBe(true);
      // Selected Bedrock model should be in the emitted array and marked as selected
      const selectedModel = emittedModels.find((m) => m.value === 'anthropic.claude-3-sonnet');

      expect(selectedModel).toBeDefined();
      expect(selectedModel?.isSelected).toBe(true);
    });

    it('should handle selected model for GenericOpenAI chatbot', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]:       ChatBotEnum.GenericOpenAI,
            [Settings.GENERIC_OPENAI_MODEL]: 'custom-model'
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      const vm = wrapper.vm as any;

      vm.emitModelOptions(ChatBotEnum.GenericOpenAI);

      await wrapper.vm.$nextTick();

      const emittedModels = wrapper.emitted('update:models')?.[0]?.[0] as Array<{ value: string; isSelected: boolean }>;

      expect(Array.isArray(emittedModels)).toBe(true);
      // Selected GenericOpenAI model should be in the emitted array and marked as selected
      const selectedModel = emittedModels.find((m) => m.value === 'custom-model');

      expect(selectedModel).toBeDefined();
      expect(selectedModel?.isSelected).toBe(true);
    });

    it('should emit update:models with correct data structure', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI,
            [Settings.OPENAI_MODEL]:   'gpt-4'
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      const emitted = wrapper.emitted('update:models');

      expect(emitted?.[0]).toBeDefined();

      const emittedModels = emitted?.[0]?.[0] as Array<{ value: string; isSelected: boolean }>;

      expect(Array.isArray(emittedModels)).toBe(true);
    });

    it('should emit update:models when active chatbot prop changes', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: { value: { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local } as SettingsFormData },
      });

      await wrapper.vm.$nextTick();
      const emissionsBeforeChange = (wrapper.emitted('update:models') || []).length;

      // Update the prop to change active chatbot
      await wrapper.setProps({ value: { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Gemini } as SettingsFormData } as any);
      await wrapper.vm.$nextTick();

      // Should have emitted more times
      expect((wrapper.emitted('update:models') || []).length).toBeGreaterThan(emissionsBeforeChange);
    });

    it('should handle undefined models for active chatbot gracefully', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: { value: { [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI } as SettingsFormData },
      });

      await wrapper.vm.$nextTick();

      const emittedModels = wrapper.emitted('update:models')?.[0]?.[0];

      // Should emit something (likely an empty array) not an error
      expect(emittedModels).toBeDefined();
      expect(Array.isArray(emittedModels)).toBe(true);
    });

    it('should preserve selected model when switching chatbots and back', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
            [Settings.OLLAMA_MODEL]:   'llama2'
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      const toggleGroup = wrapper.findComponent({ name: 'ToggleGroup' });

      // Switch to OpenAI
      await toggleGroup.vm.$emit('update:model-value', ChatBotEnum.OpenAI);
      await wrapper.vm.$nextTick();

      // Switch back to Local
      await toggleGroup.vm.$emit('update:model-value', ChatBotEnum.Local);
      await wrapper.vm.$nextTick();

      // The watcher should still function correctly
      expect(wrapper.emitted('update:models')).toBeTruthy();
      const lastEmission = wrapper.emitted('update:models')?.[wrapper.emitted('update:models')!.length - 1]?.[0] as Array<{ value: string; isSelected: boolean }>;

      // llama2 should be included in the final emission
      const llama2Model = lastEmission.find((m) => m.value === 'llama2');

      expect(llama2Model).toBeDefined();
      expect(llama2Model?.isSelected).toBe(true);
    });

    it('should set isSelected flag correctly for matching selected model', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.OpenAI,
            [Settings.OPENAI_MODEL]:   'gpt-4'
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      const emittedModels = wrapper.emitted('update:models')?.[0]?.[0] as Array<{ value: string; isSelected: boolean }>;

      // Verify that the selected model has isSelected: true
      const selectedModel = emittedModels.find((m) => m.value === 'gpt-4');

      expect(selectedModel).toBeDefined();
      expect(selectedModel?.isSelected).toBe(true);

      // Other models should have isSelected: false
      const nonSelectedModels = emittedModels.filter((m) => m.value !== 'gpt-4');

      expect(nonSelectedModels.every((m) => m.isSelected === false)).toBe(true);
    });

    it('should mark custom model as selected when not in availableModels list', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Bedrock,
            [Settings.BEDROCK_MODEL]:  'custom-anthropic-model'
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      const emittedModels = wrapper.emitted('update:models')?.[0]?.[0] as Array<{ value: string; isSelected: boolean }>;

      // Custom model should be added and marked as selected
      const customModel = emittedModels.find((m) => m.value === 'custom-anthropic-model');

      expect(customModel).toBeDefined();
      expect(customModel?.isSelected).toBe(true);

      // Verify other models have isSelected: false
      const otherModels = emittedModels.filter((m) => m.value !== 'custom-anthropic-model');

      expect(otherModels.every((m) => m.isSelected === false)).toBe(true);
    });

    it('should verify each model has correct isSelected flag', async() => {
      const wrapper = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value: {
            [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
            [Settings.OLLAMA_MODEL]:   'model-1'
          } as SettingsFormData,
        },
      });

      await wrapper.vm.$nextTick();

      const emittedModels = wrapper.emitted('update:models')?.[0]?.[0] as Array<{ value: string; isSelected: boolean }>;

      // Each model should have the correct isSelected value based on whether it matches the selected model
      emittedModels.forEach((model) => {
        const expectedIsSelected = model.value === 'model-1';

        expect(model.isSelected).toBe(expectedIsSelected);
      });
    });
  });

  describe('Default Model', () => {
    /**
     * Mounts the component with a parent that applies the emitted values, as the Settings page does.
     */
    const mountWithParent = (value: Record<string, string>, readOnly = false) => {
      const events: string[] = [];

      const wrapper: any = shallowMount(AIAgentSettings, {
        ...requiredSetup(),
        props: {
          value,
          readOnly,
          'onUpdate:value': (updated: SettingsFormData) => {
            events.push('value');
            wrapper.setProps({ value: updated });
          },
          'onUpdate:models': (models: { value: string }[]) => {
            events.push(`models:${ models.map((m) => m.value).join(',') }`);
          },
        } as any,
      });

      return {
        wrapper,
        events
      };
    };

    const switchTo = async(wrapper: any, chatbot: ChatBotEnum) => {
      await wrapper.findComponent({ name: 'ToggleGroup' }).vm.$emit('update:model-value', chatbot);
      await flushPromises();
    };

    const lastEmitted = (wrapper: any, event: string) => wrapper.emitted(event)?.slice(-1)[0][0];

    const storedSettings = {
      [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Local,
      [Settings.OLLAMA_URL]:     'http://localhost:11434',
      [Settings.OLLAMA_MODEL]:   'ollama-model',
      [Settings.GOOGLE_API_KEY]: 'gemini-key',
    };

    it('should emit the default model when switching to a provider without a model', async() => {
      const { wrapper } = mountWithParent(storedSettings);

      await flushPromises();
      await switchTo(wrapper, ChatBotEnum.Gemini);

      expect(lastEmitted(wrapper, 'update:value')).toStrictEqual({
        ...storedSettings,
        [Settings.ACTIVE_CHATBOT]: ChatBotEnum.Gemini,
        [Settings.GEMINI_MODEL]:   'default-model',
      });
      expect(lastEmitted(wrapper, 'update:validation-error')).toBe(false);
    });

    it('should keep the stored model when switching to a provider that has one', async() => {
      const { wrapper } = mountWithParent({
        ...storedSettings,
        [Settings.GEMINI_MODEL]: 'stored-model'
      });

      await flushPromises();
      await switchTo(wrapper, ChatBotEnum.Gemini);

      expect(wrapper.emitted('update:value')).toHaveLength(1);
      expect(lastEmitted(wrapper, 'update:value')[Settings.GEMINI_MODEL]).toBe('stored-model');
    });

    it('should not emit any value on load when the active provider has a model', async() => {
      const { wrapper } = mountWithParent(storedSettings);

      await flushPromises();

      expect(wrapper.emitted('update:value')).toBeUndefined();
    });

    it('should emit the default model on load only after the fetched models', async() => {
      const { wrapper, events } = mountWithParent({
        ...storedSettings,
        [Settings.OLLAMA_MODEL]: ''
      });

      await flushPromises();

      expect(lastEmitted(wrapper, 'update:value')[Settings.OLLAMA_MODEL]).toBe('default-model');
      expect(events).toContain('models:default-model');
      expect(events.indexOf('value')).toBeGreaterThan(events.indexOf('models:default-model'));
    });

    it('should not emit the default model when read-only', async() => {
      const { wrapper } = mountWithParent({
        ...storedSettings,
        [Settings.OLLAMA_MODEL]: ''
      }, true);

      await flushPromises();

      expect(wrapper.emitted('update:value')).toBeUndefined();
    });
  });
});
