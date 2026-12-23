<script setup lang="ts">
import { cloneDeep } from 'lodash';
import dayjs from 'dayjs';
import {
  ref,
  onMounted,
  watch,
} from 'vue';
import { useStore } from 'vuex';
import {
  RANCHER_AI_SCHEMA,
  AGENT_NAME,
  AGENT_NAMESPACE,
  AGENT_CONFIG_SECRET_NAME,
  AGENT_CONFIG_CONFIG_MAP_NAME,
  TOOLS_CONFIG_NAME,
} from '../../product';
import { DOCS_LINK } from '../../docs';
import { warn } from '../../utils/log';
import { CONFIG_MAP, SECRET, WORKLOAD_TYPES } from '@shell/config/types';
import { SECRET_TYPES } from '@shell/config/secret';
import { useI18n } from '@shell/composables/useI18n';
import { base64Decode, base64Encode } from '@shell/utils/crypto';
import { stringify as stringifyError } from '@shell/utils/error';
import { splitSettings, validateSettings } from '../../utils/settings';
import Banner from '@components/Banner/Banner.vue';
import AsyncButton, { AsyncButtonCallback } from '@shell/components/AsyncButton.vue';
import Loading from '@shell/components/Loading.vue';
import RichTranslation from '@shell/components/RichTranslation.vue';
import AppModal from '@shell/components/AppModal.vue';
import RcButton from '@components/RcButton/RcButton.vue';
import {
  SettingsFormData, Settings, Workload, AiAgentConfigBasicSecretPayload, AIAgentConfigAuthType,
  SettingsPermissions,
  AiAgentConfigOAuth2SecretPayload,
  ModelOption,
} from './types';
import { AgentSettings, AIAgentConfigCRD, UIToolsConfigs } from '../../types';
import { AI_AGENT_LABELS } from '../../labels-annotations';
import SettingsRow from './SettingsRow.vue';
import AIAgentSettings from './sections/AIAgentSettings.vue';
import AIAgentConfigs from './sections/ai-agent-configs/index.vue';
import ChatSettings from './sections/ChatSettings.vue';
import UIToolsConfig from './sections/ui-tools-config/index.vue';
import ApplySettings from '../../dialog/ApplySettingsCard.vue';
import { useAIAgentApiComposable } from '../../composables/useAIAgentApiComposable';
import { useToolsComposable } from '../../composables/useToolsComposable';
import { useAiAgentInstallerComposable } from '../../composables/useAiAgentInstallerComposable';

/**
 * Settings page for configuring Rancher AI assistant.
 */

const store = useStore();
const { t } = useI18n(store);
// const shellApi = useShell();

// TODO: All settings will be fetched through the API in the future.
const { fetchSettings } = useAIAgentApiComposable();

const {
  isAgentNotInstalled, isInstalling, canOpenChatAndInstall, markConfigApplied, loadAiAgentApp, openChatAndInstall
} = useAiAgentInstallerComposable();

const {
  toolsRequiredAction,
  publishToolsDefinition
} = useToolsComposable();

const isLoading = ref(true);
const isSaving = ref(false);

const applySettingsCb = ref<AsyncButtonCallback | null>(null);

const aiAgentDeployment = ref<Workload | null>(null);
const chatSettings = ref<AgentSettings | null>(null);

const aiAgentSettings = ref<SettingsFormData | null>(null);

const aiAgentConfigCRDs = ref<AIAgentConfigCRD[] | null>(null);
const initAiAgentConfigCRDs = ref<AIAgentConfigCRD[]>([]);
const uiToolsSettings = ref<UIToolsConfigs | null>(null);

const modelOptions = ref<ModelOption[]>([]);

const authenticationSecrets = ref<Record<string, AiAgentConfigBasicSecretPayload | AiAgentConfigOAuth2SecretPayload | null>>({});

const permissions = ref<SettingsPermissions | null>(null);

const apiError = ref<string>('');
const hasAiAgentSettingsValidationErrors = ref<boolean>(false);
const hasAiAgentConfigsValidationErrors = ref<boolean>(false);

const buttonProps = ref({
  successLabel: t('asyncButton.apply.action'),
  successColor: 'bg-success',
});

const toolsActionResultBanner = ref<{ color: string; label: string } | null>(null);

const isAiAgentSettingsTouched = ref<boolean | null>(false);

/**
 * Fetches the rancher-ai-agent deployment.
 */
async function fetchAiAgentDeployment() {
  if (permissions.value?.list?.canListDeployments) {
    try {
      aiAgentDeployment.value = await store.dispatch('management/find', {
        type:    WORKLOAD_TYPES.DEPLOYMENT,
        id:      `${ AGENT_NAMESPACE }/${ AGENT_NAME }`
      });
    } catch (err) {
      warn('Error fetching AI agent deployment:', err);
    }
  }
}

/**
 * Fetches the chat settings from the API.
 */
async function fetchChatSettings() {
  try {
    chatSettings.value = await fetchSettings();
  } catch (err) {
    warn('Error fetching chat settings: ', err);
  }
}

/**
 * Fetches the AI agent settings from the llmConfig Secret.
 */
async function fetchAiAgentSettings() {
  const settingsFormData = {} as SettingsFormData;

  let secret;
  let configMap;

  if (permissions.value?.list?.canListConfigMaps) {
    try {
      secret = await store.dispatch(`management/find`, {
        type: SECRET,
        id:   `${ AGENT_NAMESPACE }/${ AGENT_CONFIG_SECRET_NAME }`,
        opt:  { watch: true }
      });
    } catch (err) {
      warn(`Unable to fetch the ${ AGENT_CONFIG_SECRET_NAME } secret: `, err);
    }

    for (const entry in (secret?.data || {})) {
      settingsFormData[entry as keyof SettingsFormData] = base64Decode(secret.data[entry] || '');
    }
  }

  if (permissions.value?.list?.canListConfigMaps) {
    try {
      configMap = await store.dispatch(`management/find`, {
        type: CONFIG_MAP,
        id:   `${ AGENT_NAMESPACE }/${ AGENT_CONFIG_CONFIG_MAP_NAME }`,
        opt:  { watch: true }
      });
    } catch (err) {
      warn(`Unable to fetch the ${ AGENT_CONFIG_CONFIG_MAP_NAME } configMap: `, err);
    }

    for (const entry in (configMap?.data || {})) {
      settingsFormData[entry as keyof SettingsFormData] = configMap.data[entry] || '';
    }
  }

  aiAgentSettings.value = settingsFormData;
};

/**
 * Fetches the AI agent config CRDs.
 */
async function fetchAiAgentConfigCRDs() {
  let crds: AIAgentConfigCRD[] = [];

  if (permissions.value?.list?.canListAiAgentCRDS) {
    try {
      crds = await store.dispatch(`management/findAll`, {
        type: RANCHER_AI_SCHEMA.AI_AGENT_CONFIG,
        opt:  { watch: true }
      });
    } catch (err) {
      warn('Unable to fetch AI Agent Config CRDs: ', err);
    }
  }

  aiAgentConfigCRDs.value = crds;
  initAiAgentConfigCRDs.value = cloneDeep(crds);
}

/**
 * Fetches the UI tools config from the ConfigMap.
 */
async function fetchUIToolsConfigSettings() {
  let uiToolsConfigSettings;

  if (permissions.value?.list?.canListConfigMaps) {
    let configMap;

    try {
      configMap = await store.dispatch(`management/find`, {
        type: CONFIG_MAP,
        id:   `${ AGENT_NAMESPACE }/${ TOOLS_CONFIG_NAME }`,
        opt:  { watch: true }
      });
    } catch (err) {
      warn('Unable to fetch UI Tools Config ConfigMap: ', err);
    }

    try {
      uiToolsConfigSettings = JSON.parse(configMap?.data?.config || '{}');
    } catch (err) {
      warn('Failed to parse UI Tools Config ConfigMap data:', err);
    }
  }

  uiToolsSettings.value = uiToolsConfigSettings;
}

/**
 * Updates the AI agent settings and marks the form as touched to control the growl notifications.
 */
function updateAiAgentSettings(value: SettingsFormData) {
  aiAgentSettings.value = value;
  apiError.value = '';

  isAiAgentSettingsTouched.value = true;
}

/**
 * Merges the updated CRDs status to preserve reactivity and avoid losing status updates.
 */
function mergeAiAgentConfigCRDsStatusUpdate(updatedCrds: AIAgentConfigCRD[]) {
  if (!updatedCrds || !aiAgentConfigCRDs.value) {
    return;
  }

  updatedCrds.forEach((storeCrd) => {
    const crd = aiAgentConfigCRDs.value?.find((c) => c.metadata.name === storeCrd.metadata.name);

    if (crd) {
      crd.status = storeCrd.status;
    }
  });
}

/**
 * Updates the available LLM models and resets the model for any AI agent
 * that has a custom model no longer available.
 *
 * If any AI agent's model is reset, a growl notification is shown to inform the user.
 */
function updateModelOptions(models: ModelOption[]) {
  let modelAgentsReset = [];

  for (const crd of aiAgentConfigCRDs.value || []) {
    const initCrd = initAiAgentConfigCRDs.value.find((c) => c.metadata.name === crd.metadata.name);

    const hasChangedModels = !models.find((m) => m.value === crd.spec.llmModel);

    // If the AI agent settings have been touched (post init) and the model is no longer available
    // add to the list of reset agents to notify the user.
    if (isAiAgentSettingsTouched.value && crd.spec.llmModelEnabled && hasChangedModels) {
      modelAgentsReset.push(crd.spec.displayName || crd.metadata.name);
    }

    // Reset the model if it is no longer available in the list of models.
    if (crd.spec.llmModel && !models.find((m) => m.value === crd.spec.llmModel)) {
      crd.spec.llmModelEnabled = false;
      crd.spec.llmModel = undefined;
    }

    // During initialization, the list of models could be still empty (not async fetched yet).
    // We want to preserve the initial model for any AI agent until the models are fetched and touched.
    if (!isAiAgentSettingsTouched.value && initCrd && initCrd.spec.llmModel && !!models.find((m) => m.value === initCrd.spec.llmModel)) {
      crd.spec.llmModelEnabled = initCrd.spec.llmModelEnabled;
      crd.spec.llmModel = initCrd.spec.llmModel;
    }
  }

  if (modelAgentsReset.length > 0) {
    store.dispatch('growl/warning', {
      title:   t('aiConfig.growl.modelsChanged.title', { count: modelAgentsReset.length }, true),
      message: t('aiConfig.growl.modelsChanged.message', {
        count:      modelAgentsReset.length,
        agentNames: modelAgentsReset.join(', ')
      }, true),
      timeout: 0
    }, { root: true });
  }

  modelOptions.value = models;
}

/**
 * Saves the AI agent settings.
 */
async function saveAgentSettings() {
  const formDataToSave = {} as SettingsFormData;
  const formDataObject = (aiAgentSettings.value || {}) as SettingsFormData;

  for (const key of Object.values(Settings) as Array<keyof SettingsFormData>) {
    const value = formDataObject[key];

    formDataToSave[key] = value || '';
  }

  const validationError = validateSettings(t, formDataToSave);

  if (validationError) {
    throw new Error(validationError);
  }

  const { configMapData, secretData } = splitSettings(formDataToSave);

  // Fetch both resources and check that they can be updated before writing anything, so a missing,
  // unreadable or read-only resource doesn't leave a partial update.
  const configMap = await fetchAgentSettingsResource(CONFIG_MAP, AGENT_CONFIG_CONFIG_MAP_NAME);
  const secret = await fetchAgentSettingsResource(SECRET, AGENT_CONFIG_SECRET_NAME);

  // The Secret is written first, as the rancher-ai-agent did.
  const changedResources = [
    applyAgentSettingsResourceUpdates(secret, secretData, base64Encode),
    applyAgentSettingsResourceUpdates(configMap, configMapData, (value) => value),
  ].filter((resource) => !!resource);

  const readOnlyResource = changedResources.find((resource) => !resource.canUpdate);

  if (readOnlyResource) {
    throw new Error(t('aiConfig.form.save.forbidden', {
      kind:      readOnlyResource.type,
      name:      readOnlyResource.metadata?.name,
      namespace: AGENT_NAMESPACE
    }, true));
  }

  for (const resource of changedResources) {
    try {
      await resource.save();
    } catch (err) {
      throw new Error(stringifyError(err));
    }
  }
}

/**
 * Fetches a fresh, editable copy of the given ConfigMap/Secret in the AI agent namespace.
 */
async function fetchAgentSettingsResource(type: string, name: string) {
  const notFoundError = new Error(t('aiConfig.form.save.notFound', {
    kind:      type,
    name,
    namespace: AGENT_NAMESPACE
  }, true));

  let resource;

  try {
    resource = await store.dispatch('management/find', {
      type,
      id:  `${ AGENT_NAMESPACE }/${ name }`,
      opt: { force: true }
    });
  } catch (err: any) {
    throw err?._status === 404 ? notFoundError : new Error(stringifyError(err));
  }

  if (!resource) {
    throw notFoundError;
  }

  return store.dispatch('management/clone', { resource });
}

/**
 * Applies the updates to the keys already defined in the given ConfigMap/Secret, matching the rancher-ai-agent chart contract.
 *
 * @returns The resource when any of its values changed, otherwise null.
 */
function applyAgentSettingsResourceUpdates(resource: any, updates: Record<string, string>, encode: (value: string) => string) { // eslint-disable-line no-unused-vars
  const data = { ...(resource.data || {}) };
  let changed = false;

  for (const [key, value] of Object.entries(updates)) {
    const encodedValue = encode(value);

    if (Object.prototype.hasOwnProperty.call(data, key) && data[key] !== encodedValue) {
      data[key] = encodedValue;
      changed = true;
    }
  }

  if (!changed) {
    return null;
  }

  resource.data = data;

  return resource;
}

/**
 * Saves the AI agent config CRDs.
 */
async function saveAiAgentConfigCRDs() {
  let crds = [];

  try {
    crds = await store.dispatch(`management/findAll`, {
      type: RANCHER_AI_SCHEMA.AI_AGENT_CONFIG,
      opt:  { watch: true }
    });
  } catch (err) {
    warn('Unable to fetch AI Agent Config CRDs: ', err);
  }

  const crdsToSave = aiAgentConfigCRDs.value || [];

  for (const crd of crds) {
    const existsInForm = crdsToSave.find((c) => c.metadata.name === crd.metadata.name);

    if (!existsInForm) {
      // Remove existing CRD not present in the form anymore
      try {
        await crd.remove();
      } catch (err) {
        warn(`Unable to delete AI Agent Config CRD ${ crd.metadata.name }: `, err);
      }
    }
  }

  for (const crd of crdsToSave) {
    let aiAgentConfigCRD = crds.find((c: AIAgentConfigCRD) => c.metadata.name === crd.metadata.name);

    // Update existing CRD
    if (aiAgentConfigCRD) {
      /**
       * Preserve builtIn agents and only update:
       * - enabled
       * - llmModelEnabled
       * - llmModel
       */
      if (aiAgentConfigCRD.spec.builtIn) {
        aiAgentConfigCRD.spec.enabled = crd.spec.enabled;
        aiAgentConfigCRD.spec.llmModelEnabled = crd.spec.llmModelEnabled;
        aiAgentConfigCRD.spec.llmModel = crd.spec.llmModel;
      } else {
        aiAgentConfigCRD.spec = crd.spec;
      }

    // Create new CRD
    } else {
      aiAgentConfigCRD = await store.dispatch('management/create', {
        type: RANCHER_AI_SCHEMA.AI_AGENT_CONFIG,
        ...crd,
      });
    }

    // Normalize authenticationSecret
    if (
      aiAgentConfigCRD.spec.authenticationType === AIAgentConfigAuthType.BASIC ||
      aiAgentConfigCRD.spec.authenticationType === AIAgentConfigAuthType.OAUTH2 ||
      aiAgentConfigCRD.spec.authenticationType === AIAgentConfigAuthType.HEADER
    ) {
      aiAgentConfigCRD.spec.authenticationSecret = aiAgentConfigCRD.spec.authenticationSecret?.replaceAll(`${ AGENT_NAMESPACE }/`, '');
    } else {
      delete aiAgentConfigCRD.spec.authenticationSecret;
    }

    try {
      await aiAgentConfigCRD.save();
    } catch (err) {
      warn(`Unable to create AI Agent Config CRD ${ crd.metadata.name }: `, err);
    }
  }

  initAiAgentConfigCRDs.value = [...crdsToSave];
}

/**
 * Saves the UI tools config to the ConfigMap.
 */
async function saveUIToolsConfig() {
  let configMap;

  try {
    configMap = await store.dispatch(`management/find`, {
      type: CONFIG_MAP,
      id:   `${ AGENT_NAMESPACE }/${ TOOLS_CONFIG_NAME }`,
    });
  } catch (err) {
    warn('Unable to fetch UI Tools Config ConfigMap: ', err);
  }

  if (configMap) {
    configMap.data = { config: JSON.stringify(uiToolsSettings.value || {}) };

    try {
      await configMap.save();
    } catch (err) {
      warn('Unable to save UI Tools Config ConfigMap: ', err);
    }
  } else {
    warn('UI Tools Config ConfigMap not found, cannot save settings');
  }
}

/**
 * Saves the AI agent config authentication secrets.
 */
async function saveAiAgentConfigAuthenticationSecrets() {
  for (const agent of Object.keys(authenticationSecrets.value || {})) {
    const aiAgentConfigCRD = aiAgentConfigCRDs.value?.find((c) => c.metadata.name === agent);
    const secretPayload = authenticationSecrets.value[agent];

    if (!aiAgentConfigCRD || !secretPayload) {
      continue;
    }

    let secret;

    switch (aiAgentConfigCRD.spec.authenticationType) {
    case AIAgentConfigAuthType.BASIC:
      const payload = secretPayload as AiAgentConfigBasicSecretPayload;

      if (payload.privateKey && payload.publicKey) {
        const data = {
          password: base64Encode(payload.privateKey || ''),
          username: base64Encode(payload.publicKey || ''),
        };

        secret = await store.dispatch('management/create', {
          type:     SECRET,
          metadata: {
            namespace:    AGENT_NAMESPACE,
            generateName: 'ai-agent-auth-',
            labels:       { [AI_AGENT_LABELS.MANAGED]: 'true' }
          },
          data,
        });

        secret._type = SECRET_TYPES.BASIC;
      }

      break;
    case AIAgentConfigAuthType.OAUTH2:
      const oauthPayload = secretPayload as AiAgentConfigOAuth2SecretPayload;

      const data = {
        metadataEndpoint: base64Encode(oauthPayload.metadataEndpoint || ''),
        clientID:         base64Encode(oauthPayload.clientID || ''),
        clientSecret:     base64Encode(oauthPayload.clientSecret || ''),
        scope:            base64Encode((oauthPayload.scopes || []).join(' ')),
      };

      if (data.metadataEndpoint && data.clientID && data.clientSecret) {
        try {
          secret = await store.dispatch(`management/find`, {
            type: SECRET,
            id:   `${ AGENT_NAMESPACE }/${ aiAgentConfigCRD?.spec.authenticationSecret }`,
            opt:  { watch: true }
          });
        } catch (err) {
          warn(`Secret ${ aiAgentConfigCRD?.spec.authenticationSecret } for agent ${ agent } not found, creating a new one: `, err);
        }

        if (secret) {
          secret.data = {
            ...(secret.data || {}),
            ...data,
          };
        } else {
          secret = await store.dispatch('management/create', {
            type:     SECRET,
            metadata: {
              namespace:    AGENT_NAMESPACE,
              generateName: 'ai-agent-auth-',
              labels:       { [AI_AGENT_LABELS.MANAGED]: 'true' }
            },
            data,
          });
        }

        secret._type = SECRET_TYPES.OPAQUE;
      }

      break;
    default:
      break;
    }

    if (!secret) {
      continue;
    }

    try {
      const savedSecret = await secret.save();

      // Update reference to the new secret in the corresponding AI Agent
      aiAgentConfigCRD.spec.authenticationSecret = savedSecret.metadata.name;
    } catch (err) {
      warn(`Unable to save secret ${ secret.metadata.name } for agent ${ agent }: `, err);
    }
  }
}

/**
 * Cleans up the AI agent config authentication secrets that are no longer used.
 */
async function cleanupAiAgentConfigAuthenticationSecrets() {
  // As of now, we only clean up OAUTH2 secrets
  const existingOauth2Secrets = initAiAgentConfigCRDs.value
    .filter((crd) => !!crd.spec.authenticationSecret && crd.spec.authenticationType === AIAgentConfigAuthType.OAUTH2)
    .map((crd) => crd.spec.authenticationSecret);

  for (const secretName of existingOauth2Secrets) {
    const existsInForm = aiAgentConfigCRDs.value?.find((c) => c.spec.authenticationSecret === secretName);

    if (!existsInForm) {
      try {
        const secret = await store.dispatch(`management/find`, {
          type: SECRET,
          id:   `${ AGENT_NAMESPACE }/${ secretName }`,
          opt:  { watch: true }
        });

        if (secret) {
          await secret.remove();
        }
      } catch (err) {
        warn(`Secret ${ secretName } not found or already deleted: `, err);
      }
    }
  }
}

/**
 * Redeploys the rancher-ai-agent deployment to apply new settings.
 */
async function redeployAiAgent() {
  try {
    const deployment = await store.dispatch('management/find', {
      type: 'apps.deployment',
      id:   `${ AGENT_NAMESPACE }/${ AGENT_NAME }`,
    }) as Workload;

    const metadata = deployment.spec.template.metadata ??= {};
    const annotations = metadata.annotations ??= {};

    annotations['cattle.io/timestamp'] = dayjs().toISOString();

    await deployment.save();
  } catch (err) {
    warn('Unable to fetch rancher-ai-agent deployment: ', err);
  }
}

/**
 * Saves the AI agent settings and redeploys the rancher-ai-agent deployment.
 *
 * @param btnCB Callback function to notify the result of the save operation.
 */
const save = async(btnCB: (arg: boolean) => void) => { // eslint-disable-line no-unused-vars
  try {
    if (permissions?.value?.create.canCreateSecrets) {
      // Save AI Agent Settings to Secret
      await saveAgentSettings();

      if (permissions?.value?.create.canCreateAiAgentCRDS) {
        // Save AI Agent Config authentication secrets created for the agents
        await saveAiAgentConfigAuthenticationSecrets();

        // Clean up authentication secrets for agents that have been removed from the form or have changed their authentication type
        await cleanupAiAgentConfigAuthenticationSecrets();

        // Save AI Agent Config CRDs
        await saveAiAgentConfigCRDs();
      }

      if (permissions?.value?.create.canCreateConfigMaps) {
        await saveUIToolsConfig();
      }

      // Redeploy the rancher-ai-agent deployment after save
      await redeployAiAgent();
    }

    // Reset the initial state of the AI agent config CRDs to reflect the saved state
    initAiAgentConfigCRDs.value = cloneDeep(aiAgentConfigCRDs.value || []);

    apiError.value = '';
    btnCB(true);

    markConfigApplied();
  } catch (err) {
    apiError.value = t('aiConfig.form.save.apiError', { error: stringifyError(err) }, true);
    btnCB(false);
  }

  toolsActionResultBanner.value = null;
};

function applySettings() {
  buttonProps.value.successLabel = t('asyncButton.done.success');
  buttonProps.value.successColor = 'bg-success';

  if (!!applySettingsCb.value) {
    save(applySettingsCb.value);

    isSaving.value = false;
  }
}

function discardSettings() {
  buttonProps.value.successLabel = t('asyncButton.apply.action');
  buttonProps.value.successColor = 'bg-primary';

  if (!!applySettingsCb.value) {
    applySettingsCb.value(true);
  }

  isSaving.value = false;
}

async function publishToolsDefinitionAndRefetch() {
  const { action, success, message = undefined } = await publishToolsDefinition();

  const key = success ? 'success' : 'error';

  toolsActionResultBanner.value = {
    color:   key,
    label: t(`aiConfig.form.section.tools.publish.message.admin.${ action }.action.result.${ key }`, { message }, true),
  };

  fetchUIToolsConfigSettings();
}

function showApplySettingsModal(cb: AsyncButtonCallback) {
  applySettingsCb.value = cb;

  // The agent has no chats to lose while installing
  if (isInstalling.value) {
    applySettings();

    return;
  }

  isSaving.value = true;
}

function fetchPermissions() {
  const canListConfigMaps = store.getters['management/canList'](CONFIG_MAP);
  const canListSecrets = store.getters['management/canList'](SECRET);
  const canListDeployments = store.getters['management/canList'](WORKLOAD_TYPES.DEPLOYMENT);
  const hasAiAgentCRDS = !!store.getters['management/schemaFor'](RANCHER_AI_SCHEMA.AI_AGENT_CONFIG);
  const canListAiAgentCRDS = canListSecrets && (!hasAiAgentCRDS || store.getters['management/canList'](RANCHER_AI_SCHEMA.AI_AGENT_CONFIG));

  let schema = store.getters['management/schemaFor'](RANCHER_AI_SCHEMA.AI_AGENT_CONFIG);
  const canCreateAiAgentCRDS = !!schema?.resourceMethods?.find((verb: any) => 'PUT' === verb);

  schema = store.getters['management/schemaFor'](SECRET);
  const canCreateSecrets = !!schema?.resourceMethods?.find((verb: any) => 'PUT' === verb);

  schema = store.getters['management/schemaFor'](CONFIG_MAP);
  const canCreateConfigMaps = !!schema?.resourceMethods?.find((verb: any) => 'PUT' === verb);

  permissions.value = {
    list:   {
      canListConfigMaps,
      canListSecrets,
      canListDeployments,
      canListAiAgentCRDS,
    },
    create: {
      canCreateSecrets,
      canCreateAiAgentCRDS,
      canCreateConfigMaps,
    }
  };
}

async function loadSettings() {
  isLoading.value = true;

  fetchPermissions();

  await Promise.all([fetchAiAgentDeployment(), loadAiAgentApp()]);

  if (!!aiAgentDeployment.value && !isAgentNotInstalled.value) {
    await fetchChatSettings();

    await fetchAiAgentSettings();

    await fetchAiAgentConfigCRDs();
    await fetchUIToolsConfigSettings();

    // Watch for status updates of AI Agent Config CRDs
    watch(
      () => store.getters['management/all'](RANCHER_AI_SCHEMA.AI_AGENT_CONFIG),
      mergeAiAgentConfigCRDsStatusUpdate,
      { deep: true }
    );
  }

  isLoading.value = false;
}

// The page can be already open while the installer deploys the agent, or reinstalls it
watch(isAgentNotInstalled, async(notInstalled) => {
  if (!notInstalled && !isLoading.value) {
    await loadSettings();
  }
});

onMounted(() => {
  loadSettings();
});
</script>

<template>
  <div class="ai-configs-container">
    <loading v-if="isLoading" />
    <div
      v-else
      class="ai-configs"
      data-testid="rancher-ai-ui-settings-container"
    >
      <h1 class="m-0">
        {{ t('aiConfig.form.header') }}
      </h1>

      <!-- Checked before the permissions: the AI agent CRDs don't exist until the agent is installed -->
      <div
        v-if="isAgentNotInstalled"
        class="agent-not-installed-state"
        data-testid="rancher-ai-ui-settings-agent-not-installed-state"
      >
        <i class="icon icon-ai icon-4x" />
        <h2>{{ t('aiConfig.form.agentNotInstalledState.title') }}</h2>
        <p class="text-muted">
          {{ t('aiConfig.form.agentNotInstalledState.description') }}
        </p>
        <RcButton
          v-if="canOpenChatAndInstall"
          variant="primary"
          data-testid="rancher-ai-ui-settings-agent-not-installed-state-open-chat"
          @click="openChatAndInstall()"
        >
          {{ t('aiConfig.form.agentNotInstalledState.action') }}
        </RcButton>
      </div>

      <Banner
        v-else-if="!permissions?.list?.canListDeployments || !permissions?.list?.canListConfigMaps || !permissions?.list?.canListAiAgentCRDS"
        class="m-0"
        color="warning"
      >
        <RichTranslation
          :k="'aiConfig.form.warning.missingPermissions'"
        >
          <template #docsUrl="{ content }">
            <a
              :href="`${ DOCS_LINK.PERMISSIONS }`"
              tabindex="0"
              target="_blank"
              rel="noopener noreferrer nofollow"
            >
              {{ content }} <i class="icon icon-external-link" />
              <span class="sr-only">{{ t('generic.opensInNewTab') }}</span>
            </a>
          </template>
        </RichTranslation>
      </Banner>

      <template
        v-else-if="!aiAgentDeployment || !aiAgentSettings"
      >
        <Banner
          v-if="!aiAgentDeployment"
          class="m-0"
          color="error"
          :label="t('aiConfig.form.warning.noDeployment')"
        />
        <Banner
          v-if="!aiAgentSettings"
          class="m-0"
          color="error"
          :label="t('aiConfig.form.section.provider.noSecret')"
        />
      </template>

      <template v-else>
        <settings-row
          :section-id="'ai-agent-settings'"
          :title="t('aiConfig.form.section.provider.header')"
          :description="t('aiConfig.form.section.provider.description')"
          data-testid="rancher-ai-ui-settings-ai-agent-settings"
        >
          <AIAgentSettings
            :value="aiAgentSettings"
            :read-only="!permissions?.create.canCreateSecrets || !permissions?.create.canCreateConfigMaps"
            @update:value="updateAiAgentSettings"
            @update:models="updateModelOptions"
            @update:validation-error="hasAiAgentSettingsValidationErrors = $event"
          />
        </settings-row>

        <settings-row
          :section-id="'ai-agents-configs'"
          :title="t('aiConfig.form.section.aiAgent.header')"
          :description="t('aiConfig.form.section.aiAgent.description')"
          data-testid="rancher-ai-ui-settings-ai-agent-configs"
        >
          <AIAgentConfigs
            v-if="aiAgentConfigCRDs"
            :value="aiAgentConfigCRDs"
            :init-value="initAiAgentConfigCRDs"
            :models="modelOptions"
            :read-only="!permissions?.create.canCreateSecrets || !permissions?.create.canCreateAiAgentCRDS"
            @update:value="aiAgentConfigCRDs = $event"
            @update:authentication-secrets="authenticationSecrets = $event"
            @update:validation-error="hasAiAgentConfigsValidationErrors = $event"
          />
        </settings-row>

        <settings-row
          :section-id="'chat-settings'"
          :title="t('aiConfig.form.section.chat.header')"
          :description="t('aiConfig.form.section.chat.description')"
          data-testid="rancher-ai-ui-settings-chat"
        >
          <ChatSettings
            :value="aiAgentSettings"
            :read-only="!permissions?.create.canCreateConfigMaps"
            @update:value="updateAiAgentSettings"
          />
        </settings-row>

        <settings-row
          :section-id="'ui-tools-config'"
          :title="t('aiConfig.form.section.tools.header')"
          :description="t('aiConfig.form.section.tools.description')"
          :banner="toolsActionResultBanner"
          data-testid="rancher-ai-ui-settings-tools"
        >
          <UIToolsConfig
            v-if="uiToolsSettings"
            :value="uiToolsSettings"
            :read-only="!permissions?.create.canCreateConfigMaps"
            :required-action="toolsRequiredAction"
            @update:value="uiToolsSettings = $event"
            @publish:tools="publishToolsDefinitionAndRefetch"
          />
        </settings-row>

        <Banner
          v-if="!!apiError"
          class="m-0"
          color="error"
          :label="apiError"
          data-testid="rancher-ai-ui-settings-save-error"
        />

        <div class="form-footer">
          <async-button
            v-if="permissions?.create.canCreateAiAgentCRDS || permissions?.create.canCreateSecrets"
            action-label="Apply"
            data-testid="rancher-ai-ui-settings-save-button"
            :success-label="buttonProps.successLabel"
            :success-color="buttonProps.successColor"
            :disabled="hasAiAgentSettingsValidationErrors || hasAiAgentConfigsValidationErrors"
            @click="showApplySettingsModal"
          />
        </div>
      </template>
    </div>
    <app-modal
      v-if="isSaving"
      :width="400"
      :click-to-close="false"
      height="auto"
    >
      <ApplySettings
        :storage-type="chatSettings?.storageType || ''"
        @confirm="applySettings"
        @cancel="discardSettings"
      />
    </app-modal>
  </div>
</template>

<style lang="scss" scoped>
.ai-configs-container {
  display: contents;
}

.ai-configs {
  display: flex;
  flex-direction: column;
  gap: 24px;
  padding: 24px;
}

.agent-not-installed-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  padding: 48px 24px;
  text-align: center;

  h2, p {
    margin: 0;
  }
}

.form-footer {
  display: flex;
  flex-direction: row-reverse;
  margin-top: 16px;
}
</style>
