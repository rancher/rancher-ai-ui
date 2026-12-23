import { SettingsPagePo } from '@/cypress/e2e/po/settings.po';
import ApplySettingsPromptPo from '@/cypress/e2e/po/dialog/apply-settings.po';
import { aiSettingsGroupRoleBinding, aiSettingsRole } from '@/cypress/e2e/blueprints/aiSettingsGroupRole';

/**
 * Users whose permissions come from a group binding (e.g. AD/LDAP group admins) must be able to save the AI Assistant
 * settings: these are saved through the Rancher API, which honours group bindings, not by the AI agent.
 */
describe('AI Assistant Configuration with group permissions', () => {
  const settingsPage = new SettingsPagePo();
  const namespace = 'cattle-ai-agent-system';

  const username = `e2e-ai-group-user-${ Date.now() }`;
  let userId = '';

  const initValues = {
    llm:    'ollama',
    apiKey: 'empty',
  };

  const updatedValues = {
    llm:    'gemini',
    apiKey: 'group-user-api-key',
  };

  const restoreSettings = () => cy.updateAiAssistantConfigs({
    ACTIVE_LLM:     initValues.llm,
    GOOGLE_API_KEY: initValues.apiKey
  });

  before(() => {
    cy.login();

    // A standard user, without any permission on the AI agent namespace of its own
    cy.createRancherResource('v1', 'management.cattle.io.users', {
      type:               'user',
      enabled:            true,
      mustChangePassword: false,
      username
    }).then((resp: any) => {
      userId = resp.body.id;

      cy.env(['password']).then(({ password }) => {
        cy.createRancherResource('v1', 'secrets', {
          type:     'secret',
          metadata: {
            namespace: 'cattle-local-user-passwords',
            name:      userId
          },
          data: { password: btoa(password) }
        });
      });

      cy.createRancherResource('v1', 'management.cattle.io.globalrolebindings', {
        type:           'management.cattle.io.globalrolebinding',
        metadata:       { generateName: 'grb-' },
        globalRoleName: 'user',
        userName:       userId
      });

      // Access to the local cluster only: the AI agent namespace is not in a project, so no permission on it comes from here
      cy.createRancherResource('v1', 'management.cattle.io.clusterroletemplatebindings', {
        type:             'management.cattle.io.clusterroletemplatebinding',
        metadata:         {
          namespace:    'local',
          generateName: 'crtb-'
        },
        clusterName:      'local',
        roleTemplateName: 'cluster-member',
        userName:         userId
      });
    });

    // The AI settings permissions are granted only through the group of all authenticated users
    cy.createRancherResource('v1', 'rbac.authorization.k8s.io.roles', aiSettingsRole, false);
    cy.createRancherResource('v1', 'rbac.authorization.k8s.io.rolebindings', aiSettingsGroupRoleBinding, false);
  });

  after(() => {
    cy.login();

    cy.deleteRancherResource('v1', 'rbac.authorization.k8s.io.rolebindings', `${ namespace }/${ aiSettingsGroupRoleBinding.metadata.name }`, false);
    cy.deleteRancherResource('v1', 'rbac.authorization.k8s.io.roles', `${ namespace }/${ aiSettingsRole.metadata.name }`, false);

    if (userId) {
      cy.deleteRancherResource('v1', 'management.cattle.io.users', userId, false);
    }

    // The next specs expect the initial settings, also when this one fails halfway
    restoreSettings();
  });

  beforeEach(() => {
    // Restore initial AI Assistant settings if this is a retry; the user under test must not do it
    if (Cypress.currentRetry > 0) {
      cy.login();
      restoreSettings();
    }

    cy.env(['password']).then(({ password }) => cy.login(username, password));

    // The admin could save the settings anyway: make sure that the session belongs to the created user
    cy.getRancherResource('v3', 'users?me=true').then((resp: any) => {
      expect(resp.body.data[0].id).to.eq(userId);
      expect(resp.body.data[0].username).to.eq(username);
    });

    // Skip the release welcome dialog shown to new users
    cy.setUserPreference({
      'read-whatsnew': '"v99.0.0"',
      'seen-whatsnew': '"v99.0.0"'
    }, true);

    cy.waitForAIAgentRollout();
    settingsPage.goTo();
    settingsPage.waitForPage();
  });

  it('A user allowed only through a group binding saves the AI Assistant settings', () => {
    const settings = settingsPage.settings();
    const aiAgentSettings = settings.aiAgentSettings();

    cy.intercept('PUT', `**/v1/secrets/${ namespace }/llm-secret`).as('saveSecret');
    cy.intercept('PUT', `**/v1/configmaps/${ namespace }/llm-config`).as('saveConfigMap');
    cy.intercept('GET', '**/llm/gemini/models*').as('geminiModels');

    aiAgentSettings.checkExists();
    aiAgentSettings.llm(initValues.llm).isSelected();

    aiAgentSettings.llm(updatedValues.llm).select();
    // The settings can be saved only once a model is selected
    cy.wait('@geminiModels', { timeout: 30000 }).its('response.statusCode').should('eq', 200);
    aiAgentSettings.apiKeyInput().clear().type(updatedValues.apiKey);

    settings.saveButton().click();

    new ApplySettingsPromptPo().confirm();

    cy.wait('@saveSecret', { timeout: 30000 }).its('response.statusCode').should('eq', 200);
    cy.wait('@saveConfigMap', { timeout: 30000 }).its('response.statusCode').should('eq', 200);

    settings.saveButton({ timeout: 30000 }).should('contain.text', 'Saved');
    settings.saveError().should('not.exist');

    // Revisit the page to check if the settings were saved correctly
    cy.waitForAIAgentRollout();
    settingsPage.goTo();
    settingsPage.waitForPage();

    aiAgentSettings.llm(updatedValues.llm).isSelected();

    aiAgentSettings.apiKeyInput().parent().find('.hide-show').click();
    aiAgentSettings.apiKeyInput().should('have.value', updatedValues.apiKey);

    // Revert changes
    aiAgentSettings.apiKeyInput().clear().type(initValues.apiKey);
    aiAgentSettings.llm(initValues.llm).select();

    cy.intercept('PUT', `**/v1/secrets/${ namespace }/llm-secret`).as('revertSecret');
    cy.intercept('PUT', `**/v1/configmaps/${ namespace }/llm-config`).as('revertConfigMap');

    settings.saveButton().click();

    new ApplySettingsPromptPo().confirm();

    cy.wait('@revertSecret', { timeout: 30000 }).its('response.statusCode').should('eq', 200);
    cy.wait('@revertConfigMap', { timeout: 30000 }).its('response.statusCode').should('eq', 200);

    settings.saveButton({ timeout: 30000 }).should('contain.text', 'Saved');
    settings.saveError().should('not.exist');
  });
});
