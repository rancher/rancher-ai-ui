<script setup lang="ts">
import { cloneDeep, debounce } from 'lodash';
import {
  ref, computed,
  nextTick,
  onMounted,
  watch,
} from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import LabeledSelect from '@shell/components/form/LabeledSelect.vue';
import LabeledInput from '@components/Form/LabeledInput/LabeledInput.vue';
import Banner from '@components/Banner/Banner.vue';
import { _EDIT, _VIEW } from '@shell/config/query-params';
import AdvancedSection from '@shell/components/AdvancedSection.vue';
import Password from '@shell/components/form/Password.vue';
import RichTranslation from '@shell/components/RichTranslation.vue';
import formRulesGenerator from '@shell/utils/validators/formRules';
import { decodeModelKey } from '../../../utils/settings';
import { LLMProvider as ChatBotEnum } from '../../../types';
import { Settings, SettingsFormData, ValidationStatus } from '../types';
import ToggleGroup from '../../../components/toggle/toggle-group.vue';
import { useAIAgentApiComposable } from '../../../composables/useAIAgentApiComposable';

type ChatBotConfigKey = Settings.OLLAMA_URL | Settings.GOOGLE_API_KEY | Settings.OPENAI_API_KEY | Settings.AWS_BEARER_TOKEN_BEDROCK | Settings.GENERIC_OPENAI_URL;

interface ModelValidationPayload {
  status?: ValidationStatus;
  message?: string;
}

const validators = (key: string) => formRulesGenerator(t, { key });

const store = useStore();
const { t } = useI18n(store);

const props = defineProps({
  value: {
    type:     Object as () => SettingsFormData,
    default:  () => ({}),
  },
  readOnly: {
    type:    Boolean,
    default: false,
  }
});

const emit = defineEmits([
  'update:value',
  'update:models',
  'update:validation-error'
]);

const { fetchLLMModels } = useAIAgentApiComposable();

const BEDROCK_REGION_OPTIONS = [
  // North America
  'us-east-1',      // US East (N. Virginia)
  'us-east-2',      // US East (Ohio)
  'us-west-2',      // US West (Oregon)
  'ca-central-1',   // Canada (Central)
  'us-gov-west-1',  // AWS GovCloud (US-West)

  // Europe
  'eu-central-1',   // Europe (Frankfurt)
  'eu-west-1',      // Europe (Ireland)
  'eu-west-2',      // Europe (London)
  'eu-west-3',      // Europe (Paris)
  'eu-north-1',     // Europe (Stockholm)
  'eu-south-1',     // Europe (Milan)
  'eu-central-2',   // Europe (Zurich)

  // Asia Pacific
  'ap-southeast-1', // Asia Pacific (Singapore)
  'ap-southeast-2', // Asia Pacific (Sydney)
  'ap-southeast-3', // Asia Pacific (Jakarta)
  'ap-northeast-1', // Asia Pacific (Tokyo)
  'ap-northeast-2', // Asia Pacific (Seoul)
  'ap-northeast-3', // Asia Pacific (Osaka)
  'ap-south-1',     // Asia Pacific (Mumbai)
  'ap-east-1',      // Asia Pacific (Hong Kong)

  // South America
  'sa-east-1',      // South America (São Paulo)

  // Middle East & Africa
  'me-central-1',   // Middle East (UAE)
  'af-south-1'      // Africa (Cape Town)
];

const activeChatbotOptions = [
  {
    name:        t(`aiConfig.form.${ Settings.ACTIVE_CHATBOT }.options.${ ChatBotEnum.Local }.name`),
    description: t(`aiConfig.form.${ Settings.ACTIVE_CHATBOT }.options.${ ChatBotEnum.Local }.description`, {}, true),
    icon:        'icon-ollama',
    value:       ChatBotEnum.Local,
  },
  {
    name:        t(`aiConfig.form.${ Settings.ACTIVE_CHATBOT }.options.${ ChatBotEnum.OpenAI }.name`),
    description: t(`aiConfig.form.${ Settings.ACTIVE_CHATBOT }.options.${ ChatBotEnum.OpenAI }.description`, {}, true),
    icon:        'icon-openai',
    value:       ChatBotEnum.OpenAI,
  },
  {
    name:        t(`aiConfig.form.${ Settings.ACTIVE_CHATBOT }.options.${ ChatBotEnum.Gemini }.name`),
    description: t(`aiConfig.form.${ Settings.ACTIVE_CHATBOT }.options.${ ChatBotEnum.Gemini }.description`, {}, true),
    icon:        'icon-gemini',
    value:       ChatBotEnum.Gemini,
  },
  {
    name:        t(`aiConfig.form.${ Settings.ACTIVE_CHATBOT }.options.${ ChatBotEnum.Bedrock }.name`),
    description: t(`aiConfig.form.${ Settings.ACTIVE_CHATBOT }.options.${ ChatBotEnum.Bedrock }.description`, {}, true),
    icon:        'icon-aws-bedrock',
    value:       ChatBotEnum.Bedrock,
  },
  {
    name:        t(`aiConfig.form.${ Settings.ACTIVE_CHATBOT }.options.${ ChatBotEnum.GenericOpenAI }.name`),
    description: t(`aiConfig.form.${ Settings.ACTIVE_CHATBOT }.options.${ ChatBotEnum.GenericOpenAI }.description`, {}, true),
    icon:        'icon-cloud-plus',
    value:       ChatBotEnum.GenericOpenAI,
  },
];

const formData = computed<SettingsFormData>(() => {
  return {
    ...props.value,
    [Settings.ACTIVE_CHATBOT]: props.value[Settings.ACTIVE_CHATBOT] || ChatBotEnum.Local,
  };
});

function getModelKey(chatbot: ChatBotEnum | string) {
  const key = decodeModelKey(chatbot);

  return Settings[key as keyof typeof Settings];
}

const models = ref<Record<ChatBotEnum, string[]>>({} as Record<ChatBotEnum, string[]>);

/**
 * This is used to track the async validation status
 */
const modelValidation = ref([
  ChatBotEnum.Local,
  ChatBotEnum.OpenAI,
  ChatBotEnum.Gemini,
  ChatBotEnum.Bedrock,
  ChatBotEnum.GenericOpenAI
].reduce((acc, key) => {
  acc[key] = {
    status:  ValidationStatus.VALIDATING,
    message: '',
  };

  return acc;
}, {} as Record<ChatBotEnum, ModelValidationPayload>));

/**
 *  Chatbot providers like Bedrock require multiple fields to be filled in,
 *  but we want to show the error message on the specific field that is missing/invalid
 */
const errorField = ref([
  ChatBotEnum.Bedrock,
  ChatBotEnum.Local,
  ChatBotEnum.OpenAI,
  ChatBotEnum.Gemini,
  ChatBotEnum.GenericOpenAI
].reduce((acc, key) => ({
  ...acc,
  [key]: {}
}), {} as Record<ChatBotEnum, Record<string, boolean>>));

const isModelsAvailable = computed(() => {
  const activeChatbot = formData.value[Settings.ACTIVE_CHATBOT];

  if (activeChatbot === ChatBotEnum.Bedrock || activeChatbot === ChatBotEnum.GenericOpenAI) {
    return true;
  }

  if (isModelsLoading.value) {
    return false;
  }

  // If active chatbot is empty, it means the settings are untouched, so we don't want to disable the model field
  if (!models.value[activeChatbot as ChatBotEnum]?.length && !formData.value[getModelKey(activeChatbot)]) {
    return false;
  }

  return true;
});

const isModelsLoading = computed(() => {
  if (modelValidation.value[formData.value[Settings.ACTIVE_CHATBOT] as ChatBotEnum]?.status === ValidationStatus.VALIDATING) {
    return true;
  }

  return false;
});

const isRequiredRule = (key: string) => {
  const validator = validators(t(key));

  return [
    validator.required,
  ];
};

const chatbotConfigKey = computed<ChatBotConfigKey>(() => {
  const activeChatbot = formData.value[Settings.ACTIVE_CHATBOT];

  switch (activeChatbot) {
  case ChatBotEnum.OpenAI:
    return Settings.OPENAI_API_KEY;
  case ChatBotEnum.Gemini:
    return Settings.GOOGLE_API_KEY;
  case ChatBotEnum.Bedrock:
    return Settings.AWS_BEARER_TOKEN_BEDROCK;
  case ChatBotEnum.GenericOpenAI:
    return Settings.GENERIC_OPENAI_URL;
  case ChatBotEnum.Local:
  default:
    return Settings.OLLAMA_URL;
  }
});

const showBasicConfigKey = computed(() => {
  return formData.value[Settings.ACTIVE_CHATBOT] !== ChatBotEnum.Local &&
    formData.value[Settings.ACTIVE_CHATBOT] !== ChatBotEnum.Bedrock &&
    formData.value[Settings.ACTIVE_CHATBOT] !== ChatBotEnum.GenericOpenAI;
});

/**
 * Validates the AI agent settings
 */
function validateSettings(updatedForm: SettingsFormData) {
  let hasError = false;

  const chatbot = updatedForm[Settings.ACTIVE_CHATBOT];

  switch (chatbot) {
  case ChatBotEnum.Local:
    if (!updatedForm[Settings.OLLAMA_URL]) {
      hasError = true;
    }
    break;
  case ChatBotEnum.OpenAI:
    if (!updatedForm[Settings.OPENAI_API_KEY]) {
      hasError = true;
    }
    break;
  case ChatBotEnum.Gemini:
    if (!updatedForm[Settings.GOOGLE_API_KEY]) {
      hasError = true;
    }
    break;
  case ChatBotEnum.Bedrock:
    if (!updatedForm[Settings.AWS_BEARER_TOKEN_BEDROCK] || !updatedForm[Settings.AWS_REGION]) {
      hasError = true;
    }
    if (modelValidation.value[ChatBotEnum.Bedrock].status === ValidationStatus.ERROR) {
      hasError = true;
    }
    break;
  case ChatBotEnum.GenericOpenAI:
    if (!updatedForm[Settings.GENERIC_OPENAI_URL] || !updatedForm[Settings.GENERIC_OPENAI_API_KEY]) {
      hasError = true;
    }
    break;
  }

  if (!updatedForm[getModelKey(chatbot)]) {
    hasError = true;
  }

  emit('update:validation-error', hasError);
}

/**
 * Updates the model validation state for a specific chatbot.
 * @param key The chatbot provider key to update the validation for
 * @param payload An object containing the new validation status, message, and touched state
 */
function updateModelValidation(key: ChatBotEnum, payload: ModelValidationPayload = {}) {
  const status = payload.status || modelValidation.value[key].status;
  const message = payload.message || '';

  modelValidation.value[key] = {
    status,
    message,
  };
}

/**
 * Fetches the available models for the specified chatbot.
 * Makes an async API call to fetch the models and updates the model options.
 * @param chatbot The name of the chatbot provider
 */
async function fetchModels(chatbot: ChatBotEnum, options: Record<string, any> = {}) {
  const chatbotOptions: Record<string, string> = {};

  switch (chatbot) {
  case ChatBotEnum.Local:
    chatbotOptions['url'] = options.url === undefined ? formData.value[Settings.OLLAMA_URL] : options.url;
    break;
  case ChatBotEnum.Bedrock:
    chatbotOptions['bearerToken'] = options.bearerToken === undefined ? formData.value[Settings.AWS_BEARER_TOKEN_BEDROCK] : options.bearerToken;
    chatbotOptions['region'] = options.region === undefined ? formData.value[Settings.AWS_REGION] : options.region;
    break;
  }

  models.value[chatbot] = [];
  updateModelValidation(chatbot, { status: ValidationStatus.VALIDATING });

  try {
    models.value[chatbot] = await fetchLLMModels({
      name:    chatbot,
      options: chatbotOptions
    });

    updateModelValidation(chatbot, { status: ValidationStatus.SUCCESS });
  } catch (error) {
    if ((error as Error).name === 'AbortError') {
      updateModelValidation(chatbot, { status: ValidationStatus.VALIDATING });
    } else {
      updateModelValidation(chatbot, {
        status:  ValidationStatus.ERROR,
        message: (error as Error).message || t('aiConfig.form.fetchModels.error', {}, true)
      });
      /**
       * If fetching models fails, we want to clear the model field value,
       * but only if those fields are being edited (touched), and not for Bedrock...
       */
      if (chatbot === ChatBotEnum.Bedrock) {
        return;
      }
      if (Object.keys(errorField.value[chatbot] || {}).some((v) => v)) {
        formData.value[getModelKey(chatbot)] = '';
      }
    }
  }

  validateSettings({
    ...formData.value,
    [getModelKey(chatbot)]: models.value[chatbot]?.[0] || formData.value[getModelKey(chatbot)],
  });

  updateFormConfig(chatbot);
}

/**
 * Refreshes the model list for the currently active chatbot.
 * Marks the model field as touched to trigger validation and then fetches the models again.
 */
function refreshModels() {
  const activeChatbot = formData.value[Settings.ACTIVE_CHATBOT] as ChatBotEnum;

  switch (activeChatbot) {
  case ChatBotEnum.Bedrock:
    errorField.value[ChatBotEnum.Bedrock] = { [Settings.BEDROCK_MODEL]: true };
    break;
  case ChatBotEnum.Local:
    errorField.value[ChatBotEnum.Local] = { [Settings.OLLAMA_MODEL]: true };
    break;
  }

  fetchModels(activeChatbot);
}

/**
 * Selects the first available model for the given chatbot when it has none, and emits it so that the shown model is saved.
 * @param chatbot The chatbot provider whose models have been fetched.
 */
const updateFormConfig = async(chatbot: ChatBotEnum) => {
  const modelKey = getModelKey(chatbot);
  const defaultModel = models.value[chatbot]?.[0];

  if (formData.value[modelKey] || !defaultModel || modelValidation.value[chatbot].status !== ValidationStatus.SUCCESS) {
    return;
  }

  formData.value[modelKey] = defaultModel;

  if (props.readOnly) {
    return;
  }

  // The fetched models must be emitted first: once the settings are touched, the page doesn't restore the agents' custom models
  await nextTick();

  updateValue(modelKey, defaultModel);
};

/**
 * Updates the active chatbot value and related form configuration when the chatbot selection changes.
 * @param val The selected chatbot provider value.
 */
const updateChatbotValue = async(val: ChatBotEnum) => {
  updateValue(Settings.ACTIVE_CHATBOT, val);

  // Fetch models only when they are not already fetched for the selected chatbot
  if (models.value[val] === undefined && val !== ChatBotEnum.GenericOpenAI) {
    fetchModels(val);
  }

  emitModelOptions(val);
};

const updateModelValue = (val: string) => {
  const activeChatbot = formData.value[Settings.ACTIVE_CHATBOT] as ChatBotEnum;

  updateValue(getModelKey(activeChatbot), val);

  emitModelOptions(activeChatbot, val);
};

/**
 * Updates the Bedrock region value and triggers a model fetch when the region changes.
 * @param val The new Bedrock region value.
 */
const updateBedrockRegion = debounce((val: string) => {
  // We don't want to show the error message until the user starts filling the Bedrock-required fields.
  if (!!formData.value[Settings.AWS_REGION] || !!formData.value[Settings.AWS_BEARER_TOKEN_BEDROCK]) {
    errorField.value[ChatBotEnum.Bedrock] = { [Settings.AWS_REGION]: true };
  }

  updateValue(Settings.AWS_REGION, val);

  fetchModels(ChatBotEnum.Bedrock, { region: val });
}, 500);

/**
 * Updates the Bedrock token value and triggers a model fetch when the token changes.
 * @param val The new value for the AWS credential.
 */
const updateBedrockTokenValue = debounce((val: string) => {
  errorField.value[ChatBotEnum.Bedrock] = { [Settings.AWS_BEARER_TOKEN_BEDROCK]: true };

  updateValue(Settings.AWS_BEARER_TOKEN_BEDROCK, val);

  fetchModels(ChatBotEnum.Bedrock, { bearerToken: val });
}, 500);

/**
 * Updates the Ollama URL value and triggers a model fetch when the URL changes.
 * @param val The new Ollama URL value.
 */
const updateOllamaUrlValue = debounce((val: string) => {
  errorField.value[ChatBotEnum.Local] = { [Settings.OLLAMA_URL]: true };

  updateValue(Settings.OLLAMA_URL, val);

  fetchModels(ChatBotEnum.Local, { url: val });
}, 500);

/**
 * Emits an updated form data object when a value changes.
 * If the key is the active chatbot, update the form configuration and set the
 * default model.
 *
 * @param key The key in the form data to update.
 * @param val The value to set for the key.
 */
const updateValue = (key: Settings, val: string) => {
  const newValue = cloneDeep(formData.value);

  newValue[key] = val;

  emit('update:value', newValue);

  validateSettings(newValue);
};

/**
 * Emits the available models for the active chatbot
 */
const emitModelOptions = (activeChatbot: ChatBotEnum | string, model?: string) => {
  const availableModels = cloneDeep(models.value[activeChatbot as ChatBotEnum]) || [];
  const selectedModel = model === undefined ? formData.value[getModelKey(activeChatbot as ChatBotEnum)] : model;

  if (selectedModel && !availableModels.includes(selectedModel)) {
    availableModels.push(selectedModel);
  }

  const modelOptions = availableModels.map((model) => ({
    value:      model,
    isSelected: model === selectedModel
  }));

  emit('update:models', modelOptions);
};

/**
 * Watches for changes in the models for the active chatbot.
 */
watch(
  () => models.value[formData.value[Settings.ACTIVE_CHATBOT] as ChatBotEnum],
  () => emitModelOptions(formData.value[Settings.ACTIVE_CHATBOT]),
  { immediate: true }
);

onMounted(() => {
  const activeChatbot = formData.value[Settings.ACTIVE_CHATBOT];

  if (activeChatbot) {
    // We don't need to fetch models but we want to validate the settings
    if (activeChatbot === ChatBotEnum.GenericOpenAI) {
      validateSettings(formData.value);
    } else {
      fetchModels(activeChatbot as ChatBotEnum);
    }
  }
});
</script>

<template>
  <div
    v-if="props.readOnly"
    class="read-only-info"
    data-testid="rancher-ai-ui-settings-ai-agent-settings-read-only"
  >
    <Banner
      class="m-0"
      color="warning"
      :label="t('aiConfig.form.section.provider.noPermission.edit')"
    />
  </div>
  <div class="form-values">
    <ToggleGroup
      :model-value="formData[Settings.ACTIVE_CHATBOT]"
      :items="activeChatbotOptions"
      :disabled="readOnly"
      @update:model-value="(val: string | undefined) => updateChatbotValue(val as ChatBotEnum)"
    />
    <banner
      v-if="!readOnly"
      color="warning"
      class="mt-0 mb-0"
    >
      <span>
        <b>{{ t('aiConfig.form.section.provider.banner.privacy.header', {}, true) }}</b>
        <br>
        <span v-clean-html="t(`aiConfig.form.section.provider.banner.privacy.description.${ formData[Settings.ACTIVE_CHATBOT] === ChatBotEnum.Local ? 'local' : 'thirdParty' }`, {}, true)" />
      </span>
    </banner>

    <banner
      v-if="formData[Settings.ACTIVE_CHATBOT] === ChatBotEnum.GenericOpenAI && !readOnly"
      color="info"
      class="mt-0 mb-0"
    >
      <span v-clean-html="t('aiConfig.form.section.provider.banner.genericOpenAI.description', {}, true)" />
    </banner>

    <div
      v-if="formData[Settings.ACTIVE_CHATBOT] === ChatBotEnum.Local"
      class="form-field"
    >
      <LabeledInput
        :value="formData[chatbotConfigKey]"
        :label="t(`aiConfig.form.${ chatbotConfigKey }.label`)"
        :disabled="readOnly"
        :rules="isRequiredRule(`aiConfig.form.${ chatbotConfigKey }.label`)"
        :mode="readOnly ? _VIEW : _EDIT"
        data-testid="rancher-ai-ui-settings-llm-api-key-input"
        @update:value="(val: string) => updateOllamaUrlValue(val)"
      />
      <Banner
        v-if="errorField[ChatBotEnum.Local][Settings.OLLAMA_URL] && modelValidation[ChatBotEnum.Local].status === ValidationStatus.ERROR"
        class="m-0"
        color="error"
      >
        {{ modelValidation[ChatBotEnum.Local].message }}
      </Banner>
      <label class="text-label">
        {{ t(`aiConfig.form.${ chatbotConfigKey }.description`) }}
      </label>
    </div>

    <div
      v-if="!props.readOnly && showBasicConfigKey"
      class="form-field"
    >
      <Password
        :value="formData[chatbotConfigKey]"
        :label="t(`aiConfig.form.${ chatbotConfigKey }.label`)"
        :mode="readOnly ? _VIEW : _EDIT"
        :required="true"
        data-testid="rancher-ai-ui-settings-llm-api-key-input"
        @update:value="(val: string) => updateValue(chatbotConfigKey, val)"
      />
      <label class="text-label">
        {{ t(`aiConfig.form.${ chatbotConfigKey }.description`) }}
      </label>
    </div>

    <template v-if="formData[Settings.ACTIVE_CHATBOT] === ChatBotEnum.Bedrock">
      <div class="form-field">
        <LabeledSelect
          :value="formData[Settings.AWS_REGION]"
          :label="t(`aiConfig.form.${ Settings.AWS_REGION}.label`)"
          :options="BEDROCK_REGION_OPTIONS"
          :disabled="readOnly"
          :required="true"
          @update:value="(val: string) => updateBedrockRegion(val)"
        />
        <Banner
          v-if="errorField[ChatBotEnum.Bedrock][Settings.AWS_REGION] && modelValidation[ChatBotEnum.Bedrock].status === ValidationStatus.ERROR"
          class="m-0"
          color="error"
        >
          {{ modelValidation[ChatBotEnum.Bedrock].message }}
        </Banner>
        <label class="text-label">
          {{ t(`aiConfig.form.${ Settings.AWS_REGION}.description`) }}
        </label>
      </div>
      <div
        v-if="!props.readOnly"
        class="form-field"
      >
        <Password
          :value="formData[Settings.AWS_BEARER_TOKEN_BEDROCK]"
          :label="t(`aiConfig.form.${ Settings.AWS_BEARER_TOKEN_BEDROCK}.label`)"
          :mode="_EDIT"
          :required="true"
          @update:value="(val: string) => updateBedrockTokenValue(val)"
        />
        <Banner
          v-if="errorField[ChatBotEnum.Bedrock][Settings.AWS_BEARER_TOKEN_BEDROCK] && modelValidation[ChatBotEnum.Bedrock].status === ValidationStatus.ERROR"
          class="m-0"
          color="error"
        >
          {{ modelValidation[ChatBotEnum.Bedrock].message }}
        </Banner>
        <label class="text-label">
          {{ t(`aiConfig.form.${ Settings.AWS_BEARER_TOKEN_BEDROCK}.description`) }}
        </label>
      </div>
    </template>

    <template v-if="formData[Settings.ACTIVE_CHATBOT] === ChatBotEnum.GenericOpenAI">
      <div class="form-field">
        <LabeledInput
          :value="formData[Settings.GENERIC_OPENAI_URL]"
          :label="t(`aiConfig.form.${ Settings.GENERIC_OPENAI_URL }.label`)"
          :disabled="readOnly"
          :required="true"
          :rules="isRequiredRule(`aiConfig.form.${ Settings.GENERIC_OPENAI_URL }.label`)"
          :mode="readOnly ? _VIEW : _EDIT"
          @update:value="(val: string) => updateValue(Settings.GENERIC_OPENAI_URL, val)"
        />
        <label class="text-label">
          {{ t(`aiConfig.form.${ Settings.GENERIC_OPENAI_URL }.description`) }}
        </label>
      </div>
      <div
        v-if="!props.readOnly"
        class="form-field"
      >
        <Password
          :value="formData[Settings.GENERIC_OPENAI_API_KEY]"
          :label="t(`aiConfig.form.${ Settings.GENERIC_OPENAI_API_KEY }.label`)"
          :mode="_EDIT"
          :required="true"
          @update:value="(val: string) => updateValue(Settings.GENERIC_OPENAI_API_KEY, val)"
        />
        <label class="text-label">
          {{ t(`aiConfig.form.${ Settings.GENERIC_OPENAI_API_KEY }.description`) }}
        </label>
      </div>
    </template>

    <div class="form-field">
      <component
        :is="(formData[Settings.ACTIVE_CHATBOT] === ChatBotEnum.Bedrock && modelValidation[ChatBotEnum.Bedrock]?.status === ValidationStatus.ERROR) || formData[Settings.ACTIVE_CHATBOT] === ChatBotEnum.GenericOpenAI ? LabeledInput : LabeledSelect"
        :value="formData[getModelKey(formData[Settings.ACTIVE_CHATBOT])]"
        :label="t(`aiConfig.form.${ getModelKey(formData[Settings.ACTIVE_CHATBOT]) }.label`)"
        :options="models[formData[Settings.ACTIVE_CHATBOT] as ChatBotEnum] || []"
        :loading="isModelsLoading"
        :disabled="readOnly || !isModelsAvailable"
        :taggable="true"
        :searchable="true"
        :required="true"
        @update:value="updateModelValue"
      />
      <Banner
        v-if="errorField[ChatBotEnum.Bedrock][getModelKey(ChatBotEnum.Bedrock)] && formData[Settings.ACTIVE_CHATBOT] === ChatBotEnum.Bedrock && modelValidation[ChatBotEnum.Bedrock].status === ValidationStatus.ERROR"
        class="m-0"
        color="error"
      >
        {{ modelValidation[ChatBotEnum.Bedrock].message }}
      </Banner>
      <Banner
        v-if="errorField[ChatBotEnum.Local][getModelKey(ChatBotEnum.Local)] && formData[Settings.ACTIVE_CHATBOT] === ChatBotEnum.Local && modelValidation[ChatBotEnum.Local].status === ValidationStatus.ERROR"
        class="m-0"
        color="error"
      >
        {{ modelValidation[ChatBotEnum.Local].message }}
      </Banner>
      <RichTranslation
        :k="`aiConfig.form.${ getModelKey(formData[Settings.ACTIVE_CHATBOT]) }.description`"
        class="text-label"
      >
        <template #refreshModels="{ content }">
          <a
            v-if="!readOnly"
            class="text-label clickable-label"
            @click="refreshModels"
          >
            {{ content }}
          </a>
        </template>
      </RichTranslation>
    </div>

    <advanced-section
      :mode="_EDIT"
      class="mt-0 font-bold"
    >
      <div
        v-if="formData[Settings.ACTIVE_CHATBOT] === ChatBotEnum.OpenAI"
        class="form-field mt-30"
      >
        <LabeledInput
          :value="formData[Settings.OPENAI_THIRD_PARTY_URL]"
          :label="t(`aiConfig.form.${ Settings.OPENAI_THIRD_PARTY_URL }.label`)"
          :disabled="readOnly"
          @update:value="(val: string) => updateValue(Settings.OPENAI_THIRD_PARTY_URL, val)"
        />
        <label class="text-label">
          {{ t(`aiConfig.form.${ Settings.OPENAI_THIRD_PARTY_URL }.description`, {}, true) }}
        </label>
      </div>

      <!-- Removed for now, will be added back in a future release when RAG support is added
      <h4 class="mt-30">
        {{ t('aiConfig.form.section.rag.header') }}
      </h4>
      <label class="text-label">{{ t('aiConfig.form.section.rag.description') }}</label>
      <hr>
      <banner
        class="form-sub"
        color="info"
      >
        {{ t('aiConfig.form.section.rag.banner') }}
      </banner>
      <div class="form-values form-sub mb-30">
        <checkbox
          :value="formData[Settings.ENABLE_RAG]"
          :label="t(`aiConfig.form.${ Settings.ENABLE_RAG}.label`)"
          value-when-true="true"
          :disabled="readOnly"
          @update:value="(val: string) => updateValue(Settings.ENABLE_RAG, val)"
        />

        <div class="form-field">
          <labeled-input
            :value="formData[Settings.EMBEDDINGS_MODEL]"
            :label="t(`aiConfig.form.${ Settings.EMBEDDINGS_MODEL}.label`)"
            :disabled="readOnly"
            @update:value="(val: string) => updateValue(Settings.EMBEDDINGS_MODEL, val)"
          />
          <label class="text-label">
            The model used to create embeddings for RAG
          </label>
        </div>
      </div> -->

      <h4 class="mt-30">
        {{ t('aiConfig.form.section.langfuse.header') }}
      </h4>
      <label class="text-label">
        {{ t('aiConfig.form.section.langfuse.description') }}
      </label>
      <hr>
      <banner
        class="form-sub"
        color="info"
      >
        {{ t('aiConfig.form.section.langfuse.banner') }}
      </banner>
      <div class="form-values form-sub">
        <div class="form-field">
          <labeled-input
            :value="formData[Settings.LANGFUSE_HOST]"
            :label="t(`aiConfig.form.${ Settings.LANGFUSE_HOST}.label`)"
            :disabled="readOnly"
            @update:value="(val: string) => updateValue(Settings.LANGFUSE_HOST, val)"
          />
          <label class="text-label">
            {{ t(`aiConfig.form.${ Settings.LANGFUSE_HOST}.description`) }}
          </label>
        </div>

        <div class="form-field">
          <labeled-input
            :value="formData[Settings.LANGFUSE_PUBLIC_KEY]"
            :label="t(`aiConfig.form.${ Settings.LANGFUSE_PUBLIC_KEY}.label`)"
            :disabled="readOnly"
            @update:value="(val: string) => updateValue(Settings.LANGFUSE_PUBLIC_KEY, val)"
          />
          <label class="text-label">
            {{ t(`aiConfig.form.${ Settings.LANGFUSE_PUBLIC_KEY}.description`) }}
          </label>
        </div>

        <div
          v-if="!props.readOnly"
          class="form-field"
        >
          <password
            :value="formData[Settings.LANGFUSE_SECRET_KEY]"
            :label="t(`aiConfig.form.${ Settings.LANGFUSE_SECRET_KEY}.label`)"
            :mode="_EDIT"
            @update:value="(val: string) => updateValue(Settings.LANGFUSE_SECRET_KEY, val)"
          />
          <label class="text-label">
            {{ t(`aiConfig.form.${ Settings.LANGFUSE_SECRET_KEY}.description`) }}
          </label>
        </div>
      </div>
    </advanced-section>
  </div>
</template>

<style lang="scss" scoped>
.read-only-info {
  margin-bottom: 1.5rem;
}

.form-values {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
  flex-grow: 1;
}

.form-field {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.form-sub {
  padding-left: 1.5rem;
}

div.mt-0 {
  margin-top: 0 !important;
}

div.mb-0 {
  margin-bottom: 0 !important;
}

.clickable-label {
  text-decoration: underline;
  cursor: pointer;
}

:deep() .labeled-select {
  .icon-spinner {
    top: calc(50% - 8px);
    left: calc(100% - 48px);
  }
}
</style>
