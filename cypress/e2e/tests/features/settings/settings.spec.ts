import ProductNavPo from '@rancher/cypress/e2e/po/side-bars/product-side-nav.po';
import { SettingsPagePo as GlobalSettings } from '@rancher/cypress/e2e/po/pages/global-settings/settings.po';
import { SettingsPagePo } from '@/cypress/e2e/po/settings.po';
import ApplySettingsPromptPo from '@/cypress/e2e/po/dialog/apply-settings.po';

describe('AI Assistant Configuration', () => {
  const settingsPage = new SettingsPagePo();
  const namespace = 'cattle-ai-agent-system';
  const apiPath = `/api/v1/namespaces/${ namespace }/services/http:rancher-ai-agent:80/proxy/v1/api`;

  const initValues = {
    llm:          'ollama',
    apiKey:       'empty',
    fleetAgent:   'fleet',
    rancherAgent: 'rancher', // default built-in agent
  };

  const updatedValues = {
    llm:                 'gemini',
    apiKey:              'my-api-key',
    customAgentIdPrefix: 'agent-',
  };

  beforeEach(() => {
    cy.login();
  });

  it('Should show settings page', () => {
    const globalSettings = new GlobalSettings('_');

    globalSettings.goTo();
    globalSettings.waitForPage();

    const sideNav = new ProductNavPo();

    sideNav.navToSideMenuEntryByLabel('AI Assistant');

    cy.contains('AI Assistant Configuration').should('be.visible');
  });

  describe('AI Provider section', () => {
    beforeEach(() => {
      // Restore initial AI Assistant settings if this is a retry
      if (Cypress.currentRetry > 0) {
        cy.updateAiAssistantConfigs({
          ACTIVE_LLM:     initValues.llm,
          GOOGLE_API_KEY: initValues.apiKey
        });
      }

      cy.waitForAIAgentRollout();
      settingsPage.goTo();
      settingsPage.waitForPage();
    });

    it('It should correctly handle the AI Assistant settings', () => {
      const aiAgentSettings = settingsPage.settings().aiAgentSettings();

      aiAgentSettings.checkExists();

      aiAgentSettings.llm(initValues.llm).isSelected();

      aiAgentSettings.llm(updatedValues.llm).select();
      aiAgentSettings.llm(updatedValues.llm).isSelected();

      aiAgentSettings.apiKeyInput().parent().find('.hide-show').click();
      aiAgentSettings.apiKeyInput().should('have.value', initValues.apiKey);

      aiAgentSettings.apiKeyInput().clear().type(updatedValues.apiKey);

      cy.intercept('PUT', `**/v1/secrets/${ namespace }/llm-secret`).as('saveSecret');
      cy.intercept('PUT', `**/v1/configmaps/${ namespace }/llm-config`).as('saveConfigMap');

      settingsPage.settings().saveButton().click();

      new ApplySettingsPromptPo().confirm();

      cy.wait('@saveSecret', { timeout: 30000 }).its('response.statusCode').should('eq', 200);
      cy.wait('@saveConfigMap', { timeout: 30000 }).its('response.statusCode').should('eq', 200);

      // Wait for the whole save flow (secrets, CRDs, UI tools, agent redeploy) to complete before reloading the page
      settingsPage.settings().saveButton({ timeout: 30000 }).should('contain.text', 'Saved');

      // Revisit the page to check if the settings were saved correctly
      cy.waitForAIAgentRollout();
      settingsPage.goTo();
      settingsPage.waitForPage();
      aiAgentSettings.checkExists();

      aiAgentSettings.llm(updatedValues.llm).isSelected();

      aiAgentSettings.apiKeyInput().parent().find('.hide-show').click();
      aiAgentSettings.apiKeyInput().should('have.value', updatedValues.apiKey);

      // Revert changes
      aiAgentSettings.apiKeyInput().clear().type(initValues.apiKey);
      aiAgentSettings.llm(initValues.llm).select();

      cy.intercept('PUT', `**/v1/secrets/${ namespace }/llm-secret`).as('revertSecret');
      cy.intercept('PUT', `**/v1/configmaps/${ namespace }/llm-config`).as('revertConfigMap');

      settingsPage.settings().saveButton().click();

      new ApplySettingsPromptPo().confirm();

      cy.wait('@revertSecret', { timeout: 30000 }).its('response.statusCode').should('eq', 200);
      cy.wait('@revertConfigMap', { timeout: 30000 }).its('response.statusCode').should('eq', 200);

      settingsPage.settings().saveButton({ timeout: 30000 }).should('contain.text', 'Saved');
    });
  });

  describe('AI Provider section without a stored model', () => {
    // An API key is stored for the provider to select, but no model
    const restoreSettings = () => cy.updateAiAssistantConfigs({
      ACTIVE_LLM:     initValues.llm,
      GOOGLE_API_KEY: initValues.apiKey,
      GEMINI_MODEL:   ''
    });

    beforeEach(() => {
      restoreSettings();

      settingsPage.goTo();
      settingsPage.waitForPage();
    });

    after(() => {
      cy.login();
      restoreSettings();
    });

    it('It should save the default model when only the provider is changed', () => {
      const settings = settingsPage.settings();
      const aiAgentSettings = settings.aiAgentSettings();

      cy.intercept('GET', `**/llm/${ updatedValues.llm }/models*`).as('models');
      cy.intercept('PUT', `**/v1/configmaps/${ namespace }/llm-config`).as('saveConfigMap');

      aiAgentSettings.llm(initValues.llm).isSelected();
      aiAgentSettings.llm(updatedValues.llm).select();

      cy.wait('@models', { timeout: 30000 }).then(({ response }) => {
        const defaultModel = response?.body[0];

        expect(defaultModel).to.be.a('string').and.not.eq('');

        // The model is shown without selecting it
        aiAgentSettings.self().should('contain.text', defaultModel);

        settings.saveButton().click();

        new ApplySettingsPromptPo().confirm();

        cy.wait('@saveConfigMap', { timeout: 30000 }).then(({ request, response: saved }) => {
          const { data } = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;

          expect(data.ACTIVE_LLM).to.eq(updatedValues.llm);
          expect(data.GEMINI_MODEL).to.eq(defaultModel);
          expect(saved?.statusCode).to.eq(200);
        });
      });

      settings.saveButton({ timeout: 30000 }).should('contain.text', 'Saved');
      settings.saveError().should('not.exist');
    });
  });

  describe('AI Agents section', () => {
    beforeEach(() => {
      cy.waitForAIAgentRollout();
      settingsPage.goTo();
      settingsPage.waitForPage();
    });

    it('It should correctly show the AI Agents', () => {
      const aiAgentConfigs = settingsPage.settings().aiAgentConfigs();

      aiAgentConfigs.checkExists();

      // Check that Rancher Agent tab is shown
      aiAgentConfigs.tabs().getTab(initValues.rancherAgent).checkExists();

      // Check that multiple agents info message is shown
      aiAgentConfigs.self().should('contain', 'Because you have multiple AI agents enabled, you will be able to choose between “Adaptive Mode”');

      // Check that Rancher Agent is enabled and locked (it is a built-in agent)
      aiAgentConfigs.tabs().assertTabIsActive(`[data-testid="${ initValues.rancherAgent }"]`);
      aiAgentConfigs.self().should('contain', 'This AI agent is locked');
    });

    it('It should correctly add new AI Agent', () => {
      const aiAgentConfigs = settingsPage.settings().aiAgentConfigs();

      // Add a custom AI Agent
      aiAgentConfigs.tabs().addTab();

      // The new agent id depends on the number of existing agents (an agent saved by a previous attempt shifts it),
      // so target the new tab, which is the active one right after adding it, by its exact id
      aiAgentConfigs.tabs().getActiveTabByPrefix(updatedValues.customAgentIdPrefix)
        .invoke('attr', 'data-testid')
        .as('newAgentTestId');

      aiAgentConfigs.self().should('not.contain', 'This AI agent is locked');

      // Check that Save button is disabled since the new agent has validation errors -> missing MCP URL
      settingsPage.settings().saveButton().should('be.disabled');

      // Fill the required fields for the custom agent and check that the Save button is enabled
      aiAgentConfigs.mcpUrlInput().set('http://my-mcp-url:8080');
      aiAgentConfigs.descriptionInput().type('Custom agent description');
      aiAgentConfigs.guidelinesInput().type('Custom agent guidelines');

      settingsPage.settings().saveButton().should('be.enabled');

      settingsPage.settings().saveButton().click();

      new ApplySettingsPromptPo().confirm();

      settingsPage.settings().saveButton().should('contain.text', 'Saved');

      // Check that the new agent tab is showing error status due to invalid MCP URL
      cy.get<string>('@newAgentTestId').then((testId) => aiAgentConfigs.tabs().assertTabHasLabelIcon(`[data-testid="${ testId }"]`, 'icon-error'));

      // Revisit the page to check if the settings were saved correctly
      cy.waitForAIAgentRollout();
      settingsPage.goTo();
      settingsPage.waitForPage();

      cy.get<string>('@newAgentTestId').then((testId) => aiAgentConfigs.tabs().assertTabIsActive(`[data-testid="${ testId }"]`));
      aiAgentConfigs.mcpUrlInput().self().should('have.value', 'http://my-mcp-url:8080');

      // Check that the new agent tab is showing error status due to invalid MCP URL
      cy.get<string>('@newAgentTestId').then((testId) => aiAgentConfigs.tabs().assertTabHasLabelIcon(`[data-testid="${ testId }"]`, 'icon-error'));
    });

    it('It should correctly remove an existing AI Agent', () => {
      const aiAgentConfigs = settingsPage.settings().aiAgentConfigs();

      // The custom agent saved by the previous test is the active tab on load: target it by its exact id,
      // as the id depends on the number of existing agents (an agent left by a previous attempt shifts it)
      aiAgentConfigs.tabs().getActiveTabByPrefix(updatedValues.customAgentIdPrefix)
        .invoke('attr', 'data-testid')
        .as('removedAgentTestId');

      // Remove the custom AI Agent
      aiAgentConfigs.tabs().removeTab();

      cy.get<string>('@removedAgentTestId').then((testId) => aiAgentConfigs.self().find(`[data-testid="${ testId }"]`).should('not.exist'));

      settingsPage.settings().saveButton().click();

      new ApplySettingsPromptPo().confirm();

      settingsPage.settings().saveButton({ timeout: 30000 }).should('contain.text', 'Saved');

      // Revisit the page to check if the settings were saved correctly
      cy.waitForAIAgentRollout();
      settingsPage.goTo();
      settingsPage.waitForPage();

      cy.get<string>('@removedAgentTestId').then((testId) => aiAgentConfigs.self().find(`[data-testid="${ testId }"]`).should('not.exist'));
      aiAgentConfigs.tabs().assertTabIsActive(`[data-testid="${ initValues.rancherAgent }"]`);
    });

    it('It should correctly setup OAuth2 authentication', () => {
      const aiAgentConfigs = settingsPage.settings().aiAgentConfigs();

      // Add a custom AI Agent
      aiAgentConfigs.tabs().addTab();

      // The new agent id depends on the number of existing agents (an agent saved by a previous attempt shifts it),
      // so target the new tab, which is the active one right after adding it, by its exact id
      aiAgentConfigs.tabs().getActiveTabByPrefix(updatedValues.customAgentIdPrefix)
        .invoke('attr', 'data-testid')
        .as('newAgentTestId');

      cy.get<string>('@newAgentTestId').then((testId) => aiAgentConfigs.tabs().assertTabIsActive(`[data-testid="${ testId }"]`));

      settingsPage.settings().saveButton().should('be.disabled');

      aiAgentConfigs.mcpUrlInput().set('http://my-mcp-url:8080');

      // Fill the required fields for OAuth2 authentication
      aiAgentConfigs.authenticationTypeSelector().toggle();
      aiAgentConfigs.authenticationTypeSelector().clickOptionWithLabel('OAuth2 authentication');

      settingsPage.settings().saveButton().should('be.disabled');

      cy.intercept('GET', `${ apiPath }/oauth2/metadata?*`, {
        statusCode: 200,
        body:       {
          metadataEndpoint: 'http://my-metadata-endpoint:8080',
          scopesSupported:  ['scope1', 'scope2']
        }
      }).as('metadataDiscovery');

      aiAgentConfigs.metadataDiscoveryButton().click();

      cy.wait('@metadataDiscovery');

      // Verify that the metadata discovery populated the metadata endpoint and scopes
      aiAgentConfigs.self().should('contain.text', 'The metadata endpoint and scope details were successfully retrieved and filled it automatically.');
      aiAgentConfigs.metadataEndpointInput().self().should('have.value', 'http://my-metadata-endpoint:8080');

      // Save button should still be disabled since the client registration is not done yet
      settingsPage.settings().saveButton().should('be.disabled');

      aiAgentConfigs.scopesSelector().toggle();
      aiAgentConfigs.scopesSelector().clickOptionWithLabel('scope1');

      cy.intercept('POST', `${ apiPath }/oauth2/dynamic-registration`, {
        statusCode: 200,
        body:       {
          clientId:     'my-client-id',
          clientSecret: 'my-client-secret',
        }
      }).as('clientInfoDiscovery');

      aiAgentConfigs.clientInfoDiscoveryButton().click();

      // Verify that the client registration discovery populated the client ID and secret
      aiAgentConfigs.self().should('contain.text', 'The client registration details were successfully retrieved and filled it automatically.');
      aiAgentConfigs.clientIdInput().self().should('have.value', 'my-client-id');
      aiAgentConfigs.clientSecretInput().self().should('have.value', 'my-client-secret');

      // Save button should still be disabled since the description and guidelines are not filled yet
      settingsPage.settings().saveButton().should('be.disabled');

      cy.wait('@clientInfoDiscovery');

      aiAgentConfigs.descriptionInput().type('Custom agent description');
      aiAgentConfigs.guidelinesInput().type('Custom agent guidelines');

      // All required fields are filled
      settingsPage.settings().saveButton().should('be.enabled');

      settingsPage.settings().saveButton().click();

      new ApplySettingsPromptPo().confirm();

      settingsPage.settings().saveButton().should('contain.text', 'Saved');

      cy.intercept('GET', `${ apiPath }/oauth2/metadata?*`, {
        statusCode: 200,
        body:       {
          metadataEndpoint: 'http://my-metadata-endpoint:8080',
          scopesSupported:  ['scope1', 'scope2']
        }
      }).as('metadataDiscovery');

      // Revisit the page to check if the settings were saved correctly
      cy.waitForAIAgentRollout();
      settingsPage.goTo();
      settingsPage.waitForPage();

      cy.get<string>('@newAgentTestId').then((testId) => aiAgentConfigs.tabs().assertTabIsActive(`[data-testid="${ testId }"]`));
      aiAgentConfigs.mcpUrlInput().self().should('have.value', 'http://my-mcp-url:8080');
      aiAgentConfigs.authenticationTypeSelector().self().should('contain.text', 'OAuth2 authentication');

      // Wait for the metadata init fetch to populate the scopes
      cy.wait('@metadataDiscovery');

      aiAgentConfigs.authenticationTypeSelector().self().scrollIntoView();

      aiAgentConfigs.authenticationTypeSelector().self().should('contain.text', 'OAuth2 authentication');
      aiAgentConfigs.self().should('contain.text', 'Try to automatically discover the metadata endpoint and scope details below based on the MCP endpoint URL.');
      aiAgentConfigs.self().should('contain.text', 'Try to automatically discover the client registration details below based on the metadata endpoint URL.');
      aiAgentConfigs.metadataEndpointInput().self().should('have.value', 'http://my-metadata-endpoint:8080');
      aiAgentConfigs.self().should('contain.text', 'scope1');
      aiAgentConfigs.clientIdInput().self().should('have.value', 'my-client-id');
      aiAgentConfigs.clientSecretInput().self().should('have.value', 'my-client-secret');
    });
  });

  describe('Chat section', () => {
    beforeEach(() => {
      cy.waitForAIAgentRollout();
      settingsPage.goTo();
      settingsPage.waitForPage();
    });

    it('It should correctly handle the planning settings', () => {
      const chatConfig = settingsPage.settings().chatConfig();

      chatConfig.enablePlanning().isUnchecked();
      chatConfig.enablePlanning().set();
      chatConfig.enablePlanning().isChecked();

      chatConfig.enablePlanningApproval().isUnchecked();
      chatConfig.enablePlanningApproval().set();
      chatConfig.enablePlanningApproval().isChecked();

      settingsPage.settings().saveButton().click();
      new ApplySettingsPromptPo().confirm();

      // Check if the settings were saved correctly
      cy.waitForAIAgentRollout();
      settingsPage.goTo();
      settingsPage.waitForPage();

      chatConfig.enablePlanning().isChecked();
      chatConfig.enablePlanningApproval().isChecked();
    });
  });

  after(() => {
    cy.installRancherAIService();
  });
});
