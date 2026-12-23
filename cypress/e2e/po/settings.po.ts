import ComponentPo from '@rancher/cypress/e2e/po/components/component.po';
import PagePo from '@rancher/cypress/e2e/po/pages/page.po';
import { ToggleGroupPo } from './components/toggle-group.po';
import TabbedPo from './components/tabbed.po';
import CheckboxInputPo from '@rancher/cypress/e2e/po/components/checkbox-input.po';
import LabeledInputPo from '@rancher/cypress/e2e/po/components/labeled-input.po';
import LabeledSelectPo from '@rancher/cypress/e2e/po/components/labeled-select.po';

export class SettingsPagePo extends PagePo {
  private static createPath() {
    return `/c/local/settings/rancher-ai-ui`;
  }

  constructor() {
    super(SettingsPagePo.createPath());
  }

  settings() {
    return new SettingsPo(this.self());
  }

  agentNotInstalledState() {
    return new AgentNotInstalledStatePo(this.self());
  }
}

export class AgentNotInstalledStatePo extends ComponentPo {
  constructor(self: Cypress.Chainable) {
    super('[data-testid="rancher-ai-ui-settings-agent-not-installed-state"]', self);
  }

  actionButton() {
    return this.self().find('[data-testid="rancher-ai-ui-settings-agent-not-installed-state-open-chat"]');
  }
}

export class SettingsPo extends ComponentPo {
  constructor(self: Cypress.Chainable) {
    super('[data-testid="rancher-ai-ui-settings-container"]', self);
  }

  aiAgentSettings() {
    return new AiAgentSettings(this.self());
  }

  aiAgentConfigs() {
    return new AiAgentConfigs(this.self());
  }

  uiToolsConfig() {
    return new UiToolsConfig(this.self());
  }

  chatConfig() {
    return new ChatConfig(this.self());
  }

  saveButton(options?: Partial<Cypress.Timeoutable>) {
    return this.self().get('[data-testid="rancher-ai-ui-settings-save-button"]', options);
  }

  saveError() {
    return this.self().find('[data-testid="rancher-ai-ui-settings-save-error"]');
  }
}

export class AiAgentSettings extends ComponentPo {
  constructor(self: Cypress.Chainable) {
    super('[data-testid="rancher-ai-ui-settings-ai-agent-settings"]', self);
  }

  llm(llmName: string) {
    return new ToggleGroupPo().toggleOption(llmName);
  }

  apiKeyInput() {
    return this.self().get('[data-testid="rancher-ai-ui-settings-llm-api-key-input"]').find('input');
  }

  // Unlike the API keys, the Ollama URL is a plain input that holds the test id itself
  ollamaUrlInput() {
    return this.self().find('input[data-testid="rancher-ai-ui-settings-llm-api-key-input"]');
  }

  readOnlyBanner() {
    return this.self().find('[data-testid="rancher-ai-ui-settings-ai-agent-settings-read-only"]');
  }
}

export class AiAgentConfigs extends ComponentPo {
  constructor(self: Cypress.Chainable) {
    super('[data-testid="rancher-ai-ui-settings-ai-agent-configs"]', self);
  }

  tabs() {
    return new TabbedPo('[data-testid="tabbed-block"]');
  }

  enableAgent() {
    return CheckboxInputPo.byLabel(this.self(), 'Enable this agent');
  }

  mcpUrlInput() {
    return LabeledInputPo.byLabel(this.self(), 'Endpoint');
  }

  descriptionInput() {
    return cy.get('textarea[data-testid="rancher-ai-ui-settings-ai-agent-configs-description"]').first();
  }

  guidelinesInput() {
    return cy.get('textarea[data-testid="rancher-ai-ui-settings-ai-agent-configs-system-prompt"]').first();
  }

  // Oauth2 form fields
  authenticationTypeSelector() {
    return LabeledSelectPo.byLabel(this.self(), 'Type');
  }

  metadataEndpointInput() {
    return LabeledInputPo.byLabel(this.self(), 'Metadata endpoint');
  }

  scopesSelector() {
    return LabeledSelectPo.byLabel(this.self(), 'Scopes');
  }

  scopesInput() {
    return LabeledInputPo.byLabel(this.self(), 'Scopes');
  }

  clientIdInput() {
    return LabeledInputPo.byLabel(this.self(), 'Client ID');
  }

  clientSecretInput() {
    return LabeledInputPo.byLabel(this.self(), 'Client Secret');
  }

  metadataDiscoveryButton() {
    const key = 'aiConfig.form.section.aiAgent.fields.oauth2.metadata.discoverInfo';

    return this.self().get(`[data-testid="rancher-ai-ui-discovery-banner-button-${ key }"]`).filter(':visible');
  }

  clientInfoDiscoveryButton() {
    const key = 'aiConfig.form.section.aiAgent.fields.oauth2.client.discoverInfo';

    return this.self().get(`[data-testid="rancher-ai-ui-discovery-banner-button-${ key }"]`).filter(':visible');
  }
}

export class UiToolsConfig extends ComponentPo {
  constructor(self: Cypress.Chainable) {
    super('[data-testid="rancher-ai-ui-settings-tools"]', self);
  }

  intro() {
    return new UiToolsConfigIntro(this.self());
  }

  enabledCheckbox() {
    return CheckboxInputPo.byLabel(this.self(), 'Enable Tools');
  }

  guidelinesTextarea() {
    return this.self().find('textarea').first();
  }

  resetConfigButton() {
    return this.self().contains('button', 'Reset Configuration');
  }

  searchInput() {
    return this.self().find('.search-input input');
  }

  toolsGrid() {
    return this.self().find('.tools-grid');
  }

  toolCard(toolDisplayName: string) {
    return this.toolsGrid().contains('.item-card', toolDisplayName);
  }

  toolToggle(toolDisplayName: string) {
    return this.toolCard(toolDisplayName).find('.toggle-enable-tool');
  }

  resetFiltersLink() {
    return this.self().find('.reset-filters-link');
  }
}

export class ChatConfig extends ComponentPo {
  constructor(self: Cypress.Chainable) {
    super('[data-testid="rancher-ai-ui-settings-chat"]', self);
  }

  enablePlanning() {
    return CheckboxInputPo.byLabel(this.self(), 'Enable multi-step planning for complex operations ');
  }

  enablePlanningApproval() {
    return CheckboxInputPo.byLabel(this.self(), 'Require manual approval before executing a multi-step plan');
  }
}

class UiToolsConfigIntro extends ComponentPo {
  constructor(self: Cypress.Chainable) {
    super('[data-testid="rancher-ai-ui-tools-config-intro"]', self);
  }

  infoBanner() {
    return this.self().find('[data-testid="rancher-ai-ui-tools-config-info-banner"]');
  }

  actionButton() {
    return this.self().get('[data-testid="rancher-ai-ui-tools-config-action-button"]');
  }
}