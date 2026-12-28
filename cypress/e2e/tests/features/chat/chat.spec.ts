import HomePagePo from '@rancher/cypress/e2e/po/pages/home.po';
import ClusterDashboardPagePo from '@rancher/cypress/e2e/po/pages/explorer/cluster-dashboard.po';
import ClusterManagerListPagePo from '@rancher/cypress/e2e/po/pages/cluster-manager/cluster-manager-list.po';
import { FleetDashboardListPagePo } from '@rancher/cypress/e2e/po/pages/fleet/fleet-dashboard.po';
import UsersPo from '@rancher/cypress/e2e/po/pages/users-and-auth/users.po';
import ExtensionsPagePo from '@rancher/cypress/e2e/po/pages/extensions.po';
import ProductNavPo from '@rancher/cypress/e2e/po/side-bars/product-side-nav.po';
import { SettingsPagePo as GlobalSettings } from '@rancher/cypress/e2e/po/pages/global-settings/settings.po';
import { SettingsPagePo } from '@/cypress/e2e/po/settings.po';
import ChatPo from '@/cypress/e2e/po/chat.po';
import ChatPanelMenuPo from '@/cypress/e2e/po/chat-panel-menu.po';
import { HistoryPo } from '@/cypress/e2e/po/history.po';
import RancherHeaderPo from '@/cypress/e2e/po/components/rancher-header.po';
import { SlidingBadgePo } from '@/cypress/e2e/po/hook.po';
import RancherSettingsBannersPo from '@/cypress/e2e/po/components/rancher-settings-banners.po';
import ApplySettingsPromptPo from '@/cypress/e2e/po/dialog/apply-settings.po';
import { rancherAgentConfig, fleetAgentConfig, provisioningAgentConfig } from '@/cypress/e2e/blueprints/aiAgentConfigs';

describe('Chat', () => {
  const chat = new ChatPo();
  const chatMenu = new ChatPanelMenuPo();

  beforeEach(() => {
    cy.login();
  });

  describe('Availability across UI products', () => {
    it('Home', () => {
      HomePagePo.goTo();

      chat.open();
      chat.close();
    });

    it('Cluster dashboard', () => {
      const localClusterDashboard = new ClusterDashboardPagePo('local');

      localClusterDashboard.goTo();

      chat.open();
      chat.close();
    });

    it('Cluster management', () => {
      const clusterList = new ClusterManagerListPagePo();

      clusterList.goTo();
      clusterList.waitForPage();

      chat.open();
      chat.close();
    });

    it('Fleet', () => {
      const fleetDashboardPage = new FleetDashboardListPagePo('_');

      fleetDashboardPage.goTo();
      fleetDashboardPage.waitForPage();

      chat.open();
      chat.close();
    });

    it('Users', () => {
      const usersPo = new UsersPo();

      usersPo.goTo();
      usersPo.waitForPage();

      chat.open();
      chat.close();
    });

    it('Extensions', () => {
      const extensionsPo = new ExtensionsPagePo();

      extensionsPo.goTo();
      extensionsPo.waitForPage();

      chat.open();
      chat.close();
    });

    it('Settings', () => {
      const settingsPage = new GlobalSettings('_');

      settingsPage.goTo();
      settingsPage.waitForPage();

      chat.open();
      chat.close();
    });
  });

  describe('Connection and Processing labels', () => {
    before(() => {
      cy.login();
      cy.cleanChatHistory();
      cy.clearLLMResponses();
    });

    beforeEach(() => {
      cy.login();
    });

    it('It should become ready when chat is initialized', () => {
      const localClusterDashboard = new ClusterDashboardPagePo('local');

      localClusterDashboard.goTo();

      chat.open();

      chat.isNotReady();
      chat.console().isDisabled();
      chat.context().isDisabled();

      chat.isReady();
      chat.console().isNotDisabled();
      chat.context().isNotDisabled();
      chat.messagesPanel().processingState().should('not.exist');
    });

    it('It should not become ready when chat is not initialized', () => {
      const localClusterDashboard = new ClusterDashboardPagePo('local');

      localClusterDashboard.goTo();

      // Mock th WebSocket to never receive the chat-metadata message, so the chat will never become ready
      // We want to simulate delayed initialization of the chat - this can happen when several agents are defined
      // so the server takes longer to check all MCP servers and send the chat-metadata containing the agents list.
      cy.window().then((win) => {
        const OriginalWebSocket = win.WebSocket;

        cy.stub(win, 'WebSocket').callsFake((url, protocols) => {
          const ws = new OriginalWebSocket(url, protocols);

          Object.defineProperty(ws, 'onmessage', {
            set(originalListener) {
              this._onmessage = function(event: MessageEvent) {
                // Intercept the chat-metadata message and replace it with a fake one
                if (event.data.includes('<chat-metadata>')) {
                  const mockEvent = new MessageEvent('message', { data: '<chat-metadata></chat-metadata>' });

                  return originalListener.call(this, mockEvent);
                }

                return originalListener.call(this, event);
              };
            },
          });

          return ws;
        });
      });

      chat.open();

      chat.messagesPanel().processingState().contains('Preparing chat').should('be.visible');
      chat.isNotReady();
      chat.console().isDisabled();
      chat.context().isDisabled();
    });

    it('it should show Generating response label and NOT UI tools label', () => {
      HomePagePo.goTo();

      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      for (let i = 0; i < 2; i++) {
        chat.sendMessage(`Request ${ i + 1 }`);

        chat.messagesPanel().processingState('Generating response').should('be.visible');

        chat.messagesPanel().processingState('Processing UI tools').should('not.exist');

        const responseMessage = chat.getMessage(3 + (i * 2));

        responseMessage.isCompleted();
      }

      chat.messagesPanel().processingState().should('not.exist');
    });

    it('it should show Generating response label AND UI tools label', () => {
      cy.installUIToolsDefinition();

      HomePagePo.goTo();

      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      for (let i = 0; i < 2; i++) {
        chat.sendMessage(`Request ${ i + 1 }`);

        chat.messagesPanel().processingState('Generating response').should('be.visible');

        chat.messagesPanel().processingState('Processing UI tools').should('be.visible');

        const responseMessage = chat.getMessage(3 + (i * 2));

        responseMessage.isCompleted();
      }

      chat.messagesPanel().processingState().should('not.exist');

      cy.uninstallUIToolsDefinition();
    });

    it('it should support reconnections on settings changes', () => {
      // Go to Settings page
      const globalSettings = new GlobalSettings('_');
      const settingsPage = new SettingsPagePo();

      globalSettings.goTo();
      globalSettings.waitForPage();

      const sideNav = new ProductNavPo();

      sideNav.navToSideMenuEntryByLabel('AI Assistant');

      // Open the chat
      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      chat.sendMessage('User request');

      const userMessage = chat.getMessage(2);

      userMessage.containsText('User request');

      const resultMessage = chat.getMessage(3);

      resultMessage.isCompleted();

      settingsPage.settings().saveButton().click();

      new ApplySettingsPromptPo().confirm();

      // Check for the reconnecting phase
      chat.isNotReady();
      chat.processingState('Reconnecting').should('be.visible');

      // Verify that the processing message state is not visible when connection phase is visible
      chat.messagesPanel().processingState().should('not.exist');

      chat.isReady(20000);
      chat.processingState('Reconnecting').should('not.exist');

      // Check that the chat is working after reconnection
      chat.sendMessage('User request after reconnection');

      const userMessageAfterReconnection = chat.getMessage(4);

      userMessageAfterReconnection.containsText('User request after reconnection');

      const resultMessageAfterReconnection = chat.getMessage(5);

      resultMessageAfterReconnection.containsText('Mock service');

      resultMessageAfterReconnection.isCompleted();
    });

    it('it should support reconnections when opening the chat and settings changes are applying', () => {
      // Go to Settings page
      const globalSettings = new GlobalSettings('_');
      const settingsPage = new SettingsPagePo();

      globalSettings.goTo();
      globalSettings.waitForPage();

      const sideNav = new ProductNavPo();

      sideNav.navToSideMenuEntryByLabel('AI Assistant');

      // Open the chat
      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      chat.sendMessage('User request');

      const userMessage = chat.getMessage(2);

      userMessage.containsText('User request');

      const resultMessage = chat.getMessage(3);

      resultMessage.isCompleted();

      settingsPage.settings().saveButton().click();

      new ApplySettingsPromptPo().confirm();

      // Check for the reconnecting phase
      chat.isNotReady();
      chat.processingState('Reconnecting').should('be.visible');

      // Verify that the processing message state is not visible when connection phase is visible
      chat.messagesPanel().processingState().should('not.exist');

      chat.close();
      chat.open();

      // Reconnection should happen and the chat should be ready after that
      chat.isNotReady();
      chat.processingState('Connecting').should('be.visible');

      // Verify that the processing message state is not visible when connection phase is visible
      chat.messagesPanel().processingState().should('not.exist');

      chat.isReady(20000);
      chat.processingState('Connecting').should('not.exist');

      // Check that the chat is working after reconnection
      chat.sendMessage('User request after reconnection');

      const userMessageAfterReconnection = chat.getMessage(4);

      userMessageAfterReconnection.containsText('User request after reconnection');

      const resultMessageAfterReconnection = chat.getMessage(5);

      resultMessageAfterReconnection.containsText('Mock service');

      resultMessageAfterReconnection.isCompleted();
    });

    it('it should handle disconnections when the AI service becomes unavailable', () => {
      HomePagePo.goTo();

      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      cy.deleteRancherAIAgentDeployment();

      // Verify that the processing message state is not visible when connection phase is visible
      chat.messagesPanel().processingState().should('not.exist');

      // Check for the disconnected phase and error message
      chat.isNotReady();
      chat.processingState('Disconnected').should('be.visible');

      chat.getSystemErrorMessage(1).containsText('Rancher AI Agent pod not found. Please ensure the Rancher AI assistant services are correctly installed and you have the necessary permissions to access it.');

      cy.restoreRancherAIAgentDeployment({ waitForAIServiceReady: false });

      // Check for the reconnecting phase
      chat.isNotReady();
      chat.processingState('Connecting').should('be.visible');

      // Verify that the processing message state is not visible when connection phase is visible
      chat.messagesPanel().processingState().should('not.exist');

      chat.isReady(20000);
      chat.processingState('Connecting').should('not.exist');

      // Check that the chat is working after reconnection
      chat.sendMessage('User request after reconnection');

      const userMessageAfterReconnection = chat.getMessage(2);

      userMessageAfterReconnection.containsText('User request after reconnection');

      const resultMessageAfterReconnection = chat.getMessage(3);

      resultMessageAfterReconnection.containsText('Mock service');

      resultMessageAfterReconnection.isCompleted();
    });

    it('it should support reconnections when opening the chat and the AI service is unavailable', () => {
      HomePagePo.goTo();

      cy.redeployRancherAIAgent({ waitForAIServiceReady: false });

      chat.open();

      // Check for the reconnecting phase
      chat.isNotReady();
      chat.processingState('Connecting').should('be.visible');

      // Verify that the processing message state is not visible when connection phase is visible
      chat.messagesPanel().processingState().should('not.exist');

      chat.isReady(20000);
      chat.processingState('Connecting').should('not.exist');

      // Check that the chat is working after reconnection
      chat.sendMessage('User request after reconnection');

      const userMessageAfterReconnection = chat.getMessage(2);

      userMessageAfterReconnection.containsText('User request after reconnection');

      const resultMessageAfterReconnection = chat.getMessage(3);

      resultMessageAfterReconnection.containsText('Mock service');

      resultMessageAfterReconnection.isCompleted();
    });

    it('it should support reconnections from no available agents condition (chat errors handling)', () => {
      // Disable all agents
      cy.updateAgentConfig({
        ...rancherAgentConfig,
        spec: { enabled: false }
      });

      cy.updateAgentConfig({
        ...fleetAgentConfig,
        spec: { enabled: false }
      });

      cy.updateAgentConfig({
        ...provisioningAgentConfig,
        spec: { enabled: false }
      });

      const globalSettings = new GlobalSettings('_');
      const sideNav = new ProductNavPo();

      globalSettings.goTo();
      globalSettings.waitForPage();

      sideNav.navToSideMenuEntryByLabel('AI Assistant');

      cy.contains('None of your AI agents are currently enabled').should('exist');

      HomePagePo.goTo();

      chat.open();

      chat.isNotReady();
      chat.getSystemErrorMessage(1).containsText('No AI agents are available');

      // Re-install the chart, including the mcp, to make the agents available again and allow reconnection
      cy.installRancherAIService({ waitForAIServiceReady: false });

      chat.processingState('Connecting').should('be.visible');

      // Verify that the processing message state is not visible when connection phase is visible
      chat.messagesPanel().processingState().should('not.exist');

      chat.isReady(20000);
      chat.processingState('Connecting').should('not.exist');

      // Check that the chat is working after reconnection
      chat.sendMessage('User request after reconnection');

      const userMessageAfterReconnection = chat.getMessage(2);

      userMessageAfterReconnection.containsText('User request after reconnection');

      const resultMessageAfterReconnection = chat.getMessage(3);

      resultMessageAfterReconnection.containsText('Mock service');

      resultMessageAfterReconnection.isCompleted();
    });

    after(() => {
      cy.login();
      cy.uninstallUIToolsDefinition();
      cy.installRancherAIService();
    });
  });

  describe('Processing labels are not lost', () => {
    const history = new HistoryPo();

    const confirmationRequest = `<confirmation-response>${ JSON.stringify({
      type: 'external',
      name: 'externalTool',
      args: { id: 'my-id' }
    }) }</confirmation-response>`;

    // An error is only accepted while a message is open
    const errorResponse = ['<message>', '<error>{"message":"Agent failure"}</error>', '</message>'];

    // The processing label is updated 200ms after the phase: wait for a wrong phase to be displayed before checking that the label is kept
    const waitForLabelUpdate = () => cy.wait(500);

    const toggleAutoScroll = () => {
      chatMenu.toggleMenu();
      chatMenu.clickOption('Turn Auto-Scroll');
      chatMenu.isClosed();
    };

    const openChat = () => {
      HomePagePo.goTo();

      chat.open();
      chat.isReady();
      chat.getMessage(1).isCompleted();
      chat.muteAgent();
    };

    it('it should keep the Confirming label when auto-scroll is toggled after clicking Confirm', () => {
      openChat();

      chat.sendMessage('Create a resource');
      chat.receiveFromAgent(['<message>', confirmationRequest, '</message>']);

      chat.messagesPanel().processingState('Awaiting confirmation').should('be.visible');

      chat.getMessage(3).confirmButton().click();
      chat.getMessage(3).isConfirmed();

      toggleAutoScroll();
      chat.getMessage(4).containsTextValue('auto-scroll');

      waitForLabelUpdate();
      chat.messagesPanel().processingState('Confirming').should('be.visible');

      // The label is removed once the agent completes its next message
      chat.receiveFromAgent(['<message>', 'Resource created', '</message>']);

      chat.getMessage(5).isCompleted();
      chat.messagesPanel().processingState().should('not.exist');
    });

    it('it should keep the Confirming label when auto-scroll is toggled several times after clicking Confirm', () => {
      openChat();

      chat.sendMessage('Create a resource');
      chat.receiveFromAgent(['<message>', confirmationRequest, '</message>']);

      chat.getMessage(3).confirmButton().click();
      chat.messagesPanel().processingState('Confirming').should('be.visible');

      [4, 5].forEach((noticeId) => {
        toggleAutoScroll();
        chat.getMessage(noticeId).containsTextValue('auto-scroll');

        waitForLabelUpdate();
        chat.messagesPanel().processingState('Confirming').should('be.visible');
      });
    });

    it('it should show the Confirming label when auto-scroll was toggled before the confirmation request arrived', () => {
      openChat();

      chat.sendMessage('Create a resource');
      chat.receiveFromAgent(['<message>']);

      toggleAutoScroll();
      chat.getMessage(4).containsTextValue('auto-scroll');

      chat.receiveFromAgent([confirmationRequest, '</message>']);

      chat.messagesPanel().processingState('Awaiting confirmation').should('be.visible');

      chat.getMessage(3).confirmButton().click();

      chat.messagesPanel().processingState('Confirming').should('be.visible');
    });

    it('it should keep the Processing label when auto-scroll is toggled before the response starts', () => {
      openChat();

      chat.sendMessage('Request');
      chat.messagesPanel().processingState('Processing').should('be.visible');

      toggleAutoScroll();
      chat.getMessage(3).containsTextValue('auto-scroll');

      waitForLabelUpdate();
      chat.messagesPanel().processingState('Processing').should('be.visible');
    });

    it('it should remove the Confirming label when an error is received, also when auto-scroll is toggled after it', () => {
      openChat();

      chat.sendMessage('Create a resource');
      chat.receiveFromAgent(['<message>', confirmationRequest, '</message>']);

      chat.getMessage(3).confirmButton().click();
      chat.messagesPanel().processingState('Confirming').should('be.visible');

      chat.receiveFromAgent(errorResponse);
      chat.getMessage(5).containsTextValue('Agent failure');
      chat.messagesPanel().processingState().should('not.exist');

      toggleAutoScroll();
      chat.getMessage(6).containsTextValue('auto-scroll');

      waitForLabelUpdate();
      chat.messagesPanel().processingState().should('not.exist');
    });

    it('it should remove the Processing label when an error is received, also when auto-scroll is toggled after it', () => {
      openChat();

      chat.sendMessage('Request');
      chat.messagesPanel().processingState('Processing').should('be.visible');

      chat.receiveFromAgent(errorResponse);
      chat.getMessage(4).containsTextValue('Agent failure');
      chat.messagesPanel().processingState().should('not.exist');

      toggleAutoScroll();
      chat.getMessage(5).containsTextValue('auto-scroll');

      waitForLabelUpdate();
      chat.messagesPanel().processingState().should('not.exist');
    });

    it('it should not show the Confirming label when a loaded chat has a stopped response after a confirmed message', () => {
      HomePagePo.goTo();

      chat.open();
      chat.isReady();
      chat.getMessage(1).isCompleted();

      // Create a chat in the history, its messages are replaced below
      cy.enqueueLLMResponse({ text: ['Response'] });
      chat.sendMessage('Request');
      chat.getMessage(3).isCompleted();

      history.open();
      history.createChat();
      chat.getMessage(1).isCompleted();

      const message = {
        chatId:    'chat',
        agent:     null,
        tools:     [],
        createdAt: new Date().toISOString()
      };

      cy.intercept('GET', '**/chats/*/messages', [
        {
          ...message,
          role:    'user',
          message: 'Create a resource'
        },
        {
          ...message,
          role:         'agent',
          message:      confirmationRequest,
          confirmation: true
        },
        {
          ...message,
          role:    'agent',
          message: 'Partial response',
          stopped: 'message-manual-stop'
        },
      ]).as('historyMessages');

      history.open();
      history.chatItem(0).select();
      cy.wait('@historyMessages');
      chat.isReady();

      chat.getMessage(2).isConfirmed();
      chat.getMessage(3).containsTextValue('You stopped the previous response');

      waitForLabelUpdate();
      chat.messagesPanel().processingState().should('not.exist');
    });

    it('it should show the Thinking label until the thinking ends', () => {
      openChat();

      chat.sendMessage('Request');
      chat.receiveFromAgent(['<message>', '<think>', 'Let me think']);

      chat.messagesPanel().processingState('Thinking').should('be.visible');

      chat.receiveFromAgent(['</think>', 'Response']);

      chat.messagesPanel().processingState('Generating response').should('be.visible');
    });

    [
      {
        outcome:  'are loaded',
        response: {
          statusCode: 200,
          body:       []
        }
      },
      {
        outcome:  'fail to load',
        response: {
          statusCode: 500,
          body:       {}
        }
      },
    ].forEach(({ outcome, response }) => {
      it(`it should keep the Processing label when the welcome suggestions ${ outcome } after sending a message`, () => {
        cy.installUIToolsDefinition();

        let endSuggestionsRequest = () => {};
        const suggestionsRequest = new Promise<void>((resolve) => {
          endSuggestionsRequest = resolve;
        });

        cy.intercept('POST', '**/complete/ui-tools', (req) => suggestionsRequest.then(() => req.reply(response)));

        HomePagePo.goTo();

        chat.open();
        chat.messagesPanel().processingState('Initializing').should('be.visible');
        chat.muteAgent();

        chat.sendMessage('Request');
        chat.messagesPanel().processingState('Processing').should('be.visible').then(() => endSuggestionsRequest());

        chat.getMessage(1).isCompleted();

        waitForLabelUpdate();
        chat.messagesPanel().processingState('Processing').should('be.visible');
      });
    });

    after(() => {
      cy.login();
      cy.cleanChatHistory();
      cy.uninstallUIToolsDefinition();
      cy.clearLocalStorage('rancher-ai-ui');
    });
  });

  describe('Scroll handling', () => {
    const history = new HistoryPo();

    before(() => {
      cy.login();
      cy.cleanChatHistory();
      cy.clearLLMResponses();
      cy.installUIToolsDefinition();
      cy.clearLocalStorage('rancher-ai-ui*');
    });

    beforeEach(() => {
      cy.login();
    });

    it('it should automatically scroll to bottom when message stream is in progress', () => {
      HomePagePo.goTo();

      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      cy.enqueueLLMResponse({
        agentResponses: [{
          agent:   'rancher',
          mcpTool: {
            name: 'listKubernetesResources',
            args: {
              kind:      'Deployment',
              cluster:   'local',
              namespace: 'cattle-ai-agent-system'
            }
          },
        }],
        text: [
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' long response',
        ],
        uiTools:   [
          {
            name: 'suggestions',
            args: {
              suggestion1: 'Show me the resources',
              suggestion2: 'The list of clusters',
              suggestion3: 'Another suggestion',
            }
          },
          {
            name: 'explore',
            args: {
              cluster: 'local',
              route:   'pods',
              label:   'View Pods',
            }
          },
          {
            name: 'explore',
            args: {
              route:   'nodes',
              label:   'View Nodes',
            }
          },
          {
            name: 'explore',
            args: {
              cluster: 'local',
              route:   'deployments',
              label:   'View Deployments',
            }
          },
          {
            name: 'show-yaml',
            args: {
              yaml:              'test',
              label:             'Show YAML',
              resourceKind:      'Deployment',
              resourceName:      'llm-mock',
              resourceNamespace: 'cattle-ai-agent-system',
            }
          }
        ]
      });

      chat.sendMessage('Request');

      const responseMessage = chat.getMessage(3);

      responseMessage.isCompleted();

      // Wait for the UI tools to be rendered
      chat.getMessage(3).tool().suggestions(0).self()
        .should('exist');

      // Verify that the Request message is not visible and the last message is visible, meaning that the chat has scrolled to the bottom during the stream
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessage(2).self());
      chat.messagesPanel().shouldBeScrolledIntoView(chat.getMessage(3).self());

      // Verify that the Related Resources section is visible meaning that the chat has scrolled to the bottom even with the presence of UI tools and others elements in the message
      const deployments = [
        'llm-mock',
        'rancher-ai-agent',
        'rancher-mcp-server',
      ];

      deployments.forEach((name) => {
        const btn = chat.getMessage(3).resourceButton({ name });

        chat.messagesPanel().shouldBeScrolledIntoView(btn);
      });

      // Verify that the message is entirely visible and not cut, meaning that the chat has scrolled to the bottom and the user can see the full message
      chat.messagesPanel().shouldBeScrolledIntoView(chat.getMessage(3).timestamp());

      chat.messagesPanel().scrollButton().checkNotExists();
    });

    it('it should automatically scroll to bottom when receiving a confirmation message', () => {
      HomePagePo.goTo();

      chat.open();
      chat.isReady();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      cy.enqueueLLMResponse({
        agentResponses: [{
          agent:   'rancher',
          mcpTool: {
            name: 'createKubernetesResource',
            args: {
              kind:      'Pod',
              name:      'my-pod',
              manifest:  `{
                apiVersion: 'v1',
                kind:       'Pod',
                metadata:   {
                  name:      'my-pod',
                  namespace: 'default'
                },
              }`,
              cluster:   'local',
              namespace: 'default'
            }
          },
        }],
        text: 'Pod creation confirmed.'
      });

      chat.sendMessage('Create a pod named my-pod in default namespace');

      const processingState = chat.messagesPanel().processingState('Awaiting confirmation');

      // Verify the processing label is visible and not covered by the console panel
      processingState.should('be.visible').then(($phase) => {
        chat.context().panel().then(($context) => {
          const phaseRect = $phase[0].getBoundingClientRect();
          const contextRect = $context[0].getBoundingClientRect();

          expect(contextRect.top + 2).to.be.greaterThan(phaseRect.top);
        });
      });

      // Verify that the chat has scrolled down to the confirmation buttons and to the end of the confirmation message
      const confirmationMessage = chat.getMessage(3);

      chat.messagesPanel().shouldBeScrolledIntoView(confirmationMessage.confirmButton());
      chat.messagesPanel().shouldBeScrolledIntoView(confirmationMessage.self());
      chat.messagesPanel().scrollButton().checkNotExists();
    });

    it('it should not scroll to bottom when message stream is in progress and user scrolls up', () => {
      HomePagePo.goTo();

      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      cy.enqueueLLMResponse({
        text: [
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' long response',
        ],
      });

      chat.sendMessage('Request');

      const userMessage = chat.getMessage(2);

      userMessage.containsText('Request');

      chat.messagesPanel().scrollTop();

      const responseMessage = chat.getMessage(3);

      // Verify that the Request and Response messages are not visible
      chat.messagesPanel().shouldBeScrolledOutOfView(userMessage.self());
      chat.messagesPanel().shouldBeScrolledOutOfView(responseMessage.self());

      // Verify that the processing state is not visible as we scroll up
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.messagesPanel().processingState());

      // Response is still streaming...
      responseMessage.isCompleted();

      // Verify that the Request and Response messages are still not visible meaning that the chat has not scrolled to the bottom
      chat.messagesPanel().shouldBeScrolledOutOfView(userMessage.self());
      chat.messagesPanel().shouldBeScrolledOutOfView(responseMessage.self());

      chat.messagesPanel().scrollButton().self().should('be.visible');
    });

    it('it should automatically scroll to bottom when new message arrives', () => {
      HomePagePo.goTo();

      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      // Send multiple messages to expand the chat
      for (let i = 0; i < 2; i++) {
        chat.sendMessage(`Request ${ i + 1 }`);

        const responseMessage = chat.getMessage(3 + (i * 2));

        responseMessage.isCompleted();
      }

      // Verify that the request message is not visible and the last message is visible, meaning that the chat has scrolled to the bottom
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessage(2).self());
      chat.messagesPanel().shouldBeScrolledIntoView(chat.getMessage(5).self());

      chat.messagesPanel().scrollButton().checkNotExists();
    });

    it('it should automatically scroll to bottom when close and reopen the chat panel', () => {
      HomePagePo.goTo();

      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      // Send multiple messages to expand the chat
      for (let i = 0; i < 2; i++) {
        chat.sendMessage(`Request ${ i + 1 }`);

        const responseMessage = chat.getMessage(3 + (i * 2));

        responseMessage.isCompleted();
      }

      // Verify that the request message is not visible and the last message is visible, meaning that the chat has scrolled to the bottom
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessage(2).self());
      chat.messagesPanel().shouldBeScrolledIntoView(chat.getMessage(5).self());

      chat.messagesPanel().scrollButton().checkNotExists();

      chat.close();
      chat.open();

      // Verify that the chat has scrolled to the bottom after reopening and the last message is visible
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessage(2).self());
      chat.messagesPanel().shouldBeScrolledIntoView(chat.getMessage(5).self());

      chat.messagesPanel().scrollButton().checkNotExists();
    });

    it('it should scroll to bottom when clicking the scroll button', () => {
      HomePagePo.goTo();

      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      // Send multiple messages to expand the chat
      for (let i = 0; i < 2; i++) {
        chat.sendMessage(`Request ${ i + 1 }`);

        const responseMessage = chat.getMessage(3 + (i * 2));

        responseMessage.isCompleted();
      }

      chat.messagesPanel().processingState().should('not.exist');

      chat.messagesPanel().scrollTop();

      // Fast scroll button should be visible
      chat.messagesPanel().scrollButton().self().should('be.visible');

      // Verify that the last message is not visible
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessage(5).self());

      chat.messagesPanel().scrollButton().self().click();

      // Verify that the chat has scrolled to the bottom and the last message is visible
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessage(2).self());
      chat.messagesPanel().shouldBeScrolledIntoView(chat.getMessage(5).self());

      // Verify that the scroll button is not visible anymore
      chat.messagesPanel().scrollButton().checkNotExists();
    });

    it('it should scroll to bottom when the user sends a new message from the console', () => {
      HomePagePo.goTo();

      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      // Send multiple messages to expand the chat
      for (let i = 0; i < 2; i++) {
        chat.sendMessage(`Request ${ i + 1 }`);

        const responseMessage = chat.getMessage(3 + (i * 2));

        responseMessage.isCompleted();
      }

      chat.messagesPanel().processingState().should('not.exist');

      chat.messagesPanel().scrollTop();

      // Verify that the last message is not visible
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessage(5).self());
      chat.messagesPanel().scrollButton().self().should('be.visible');

      cy.enqueueLLMResponse({
        text: [
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' long response',
        ],
      });

      // Send a new message
      chat.sendMessage('New Request');

      // Verify that the chat has scrolled down to (at least) the new request
      chat.messagesPanel().shouldBeScrolledDownTo(chat.getMessage(6).self());

      const newResponseMessage = chat.getMessage(7);

      newResponseMessage.isCompleted();

      // Verify that the chat continues to scroll to the bottom and the new response is visible
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessage(6).self());
      chat.messagesPanel().shouldBeScrolledIntoView(chat.getMessage(7).self());

      chat.messagesPanel().scrollButton().checkNotExists();
    });

    it('it should scroll to bottom when the user re-sends a message', () => {
      HomePagePo.goTo();

      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      // Send multiple messages to expand the chat
      for (let i = 0; i < 2; i++) {
        chat.sendMessage(`Request ${ i + 1 }`);

        const responseMessage = chat.getMessage(3 + (i * 2));

        responseMessage.isCompleted();
      }

      chat.messagesPanel().processingState().should('not.exist');

      chat.messagesPanel().scrollTop();

      // Verify that the last message is not visible
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessage(5).self());
      chat.messagesPanel().scrollButton().self().should('be.visible');

      // Re-send the first message
      chat.getMessage(2).resendButton().click();

      // Verify that the chat has scrolled down to (at least) the new request
      chat.messagesPanel().shouldBeScrolledDownTo(chat.getMessage(6).self());
      chat.getMessage(6).containsText('Request 1');

      // Verify that the chat continues to scroll to the bottom and the new response is visible
      chat.getMessage(7).isCompleted();
      chat.messagesPanel().shouldBeScrolledIntoView(chat.getMessage(7).self());

      chat.messagesPanel().scrollButton().checkNotExists();
    });

    it('it should scroll to bottom when the user sends a message from a sliding badge', () => {
      HomePagePo.goTo();

      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      // Send multiple messages to expand the chat
      for (let i = 0; i < 2; i++) {
        chat.sendMessage(`Request ${ i + 1 }`);

        const responseMessage = chat.getMessage(3 + (i * 2));

        responseMessage.isCompleted();
      }

      chat.messagesPanel().processingState().should('not.exist');

      chat.messagesPanel().scrollTop();

      // Verify that the last message is not visible
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessage(5).self());
      chat.messagesPanel().scrollButton().self().should('be.visible');

      cy.enqueueLLMResponse({
        text: [
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' long response from sliding badge',
        ],
      });

      const homePage = new HomePagePo();

      const homeClusterList = homePage.list();

      const statusColumn = homeClusterList.resourceTable().sortableTable().row(0).column(0);

      const slidingBadge = new SlidingBadgePo(statusColumn);

      slidingBadge.click();

      // Verify that the chat has scrolled down to (at least) the new request
      chat.messagesPanel().shouldBeScrolledDownTo(chat.getMessage(6).self());

      const newResponseMessage = chat.getMessage(7);

      newResponseMessage.isCompleted();

      // Verify that the chat continues to scroll to the bottom and the new response is visible
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessage(6).self());
      chat.messagesPanel().shouldBeScrolledIntoView(chat.getMessage(7).self());
      chat.getMessage(7).containsText('long response from sliding badge');

      chat.messagesPanel().scrollButton().checkNotExists();
    });

    it('it should scroll to bottom when opening an old chat', () => {
      HomePagePo.goTo();

      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      cy.enqueueLLMResponse({
        agentResponses: [{
          agent:   'rancher',
          mcpTool: {
            name: 'listKubernetesResources',
            args: {
              kind:      'Deployment',
              cluster:   'local',
              namespace: 'cattle-ai-agent-system'
            }
          },
        }],
        text: [
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' long response',
        ],
        uiTools:   [
          {
            name: 'suggestions',
            args: {
              suggestion1: 'Show me the resources',
              suggestion2: 'The list of clusters',
              suggestion3: 'Another suggestion',
            }
          },
          {
            name: 'explore',
            args: {
              cluster: 'local',
              route:   'pods',
              label:   'View Pods',
            }
          }
        ]
      });

      chat.sendMessage('Request');

      const responseMessage = chat.getMessage(3);

      responseMessage.isCompleted();

      responseMessage.tool().explore('pods').should('exist');

      chat.messagesPanel().scrollTop();

      chat.messagesPanel().scrollButton().self().should('be.visible');

      // Verify that the last message is not visible
      chat.messagesPanel().shouldBeScrolledOutOfView(responseMessage.self());

      history.open();

      // Create a new chat to have at least 2 chats in the history
      history.createChat();

      const newChatWelcomeMessage = chat.getMessage(1);

      newChatWelcomeMessage.isCompleted();

      // Verify that the scroll button is not visible
      chat.messagesPanel().scrollButton().checkNotExists();

      // Send multiple messages to expand the second chat
      for (let i = 0; i < 2; i++) {
        chat.sendMessage(`Request ${ i + 1 }`);

        const responseMessage = chat.getMessage(3 + (i * 2));

        responseMessage.isCompleted();
      }

      chat.messagesPanel().processingState().should('not.exist');

      chat.messagesPanel().scrollTop();

      // Verify that the last message is not visible
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessage(5).self());
      chat.messagesPanel().scrollButton().self().should('be.visible');

      history.open();

      // Re-open the first chat
      history.chatItem(1).select();

      // Verify that the scroll button is not visible
      chat.messagesPanel().scrollButton().checkNotExists();

      // Verify that the chat has scrolled to the bottom and the last message is visible
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessage(1).self());
      chat.messagesPanel().shouldBeScrolledIntoView(chat.getMessage(2).self());

      // Verify that the Related Resources section is visible meaning that the chat has scrolled to the bottom even with the presence of UI tools and others elements in the message
      const deployments = [
        'llm-mock',
        'rancher-ai-agent',
        'rancher-mcp-server',
      ];

      deployments.forEach((name) => {
        const btn = chat.getMessage(2).resourceButton({ name });

        chat.messagesPanel().shouldBeScrolledIntoView(btn);
      });

      // Verify that the message is entirely visible and not cut, meaning that the chat has scrolled to the bottom and the user can see the full message
      chat.messagesPanel().shouldBeScrolledIntoView(chat.getMessage(2).timestamp());
    });

    it('it should not scroll to bottom when auto-scroll is OFF', () => {
      HomePagePo.goTo();

      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      // Set auto-scroll to OFF and verify that the preference is applied
      chatMenu.toggleMenu();

      chatMenu.clickOption('Turn Auto-Scroll OFF');

      const autoScrollMessage = chat.getMessage(2);

      autoScrollMessage.containsText('The auto-scroll of the chat window is now turned OFF').and('be.visible');

      cy.wait(200);

      chatMenu.toggleMenu();

      chatMenu.self().should('contain.text', 'Turn Auto-Scroll ON');

      chatMenu.toggleMenu();

      cy.enqueueLLMResponse({
        text: [
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' very very', ' very very', ' very very',
          ' long response',
        ],
      });

      // Long responses should stop auto-scrolling when reaching the bottom
      chat.sendMessage('Request 1');

      const requestMessage = chat.getMessage(3);
      const responseMessage = chat.getMessage(4);

      responseMessage.isCompleted();

      chat.messagesPanel().processingState().should('not.exist');

      // Verify that the request message is visible and the response message is not fully visible as auto-scroll is off
      chat.messagesPanel().shouldBeScrolledIntoView(requestMessage.self());
      responseMessage.isFullyVisible().should('be.false');

      // Verify that the scroll button exists since auto-scroll is off
      chat.messagesPanel().scrollButton().checkExists();
    });

    it('It should not scroll when interacting with actionable items on messages (expand/collapse of planning messages)', () => {
      HomePagePo.goTo();

      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      // Mock a planning message
      const payload = JSON.stringify({
        tasks: [
          {
            task:   'Planning Task',
            agent:  'Agent 1',
            status: 'completed'
          },
          {
            task:   'Another Planning Task',
            agent:  'Agent 2',
            status: 'completed'
          }
        ],
        status:   'completed',
        approval: true
      });

      cy.enqueueLLMResponse({ text: `<plan>${ payload }</plan>` });

      chat.sendMessage('Create a namespace and a Pod in it');

      const planningMessage = chat.getMessage(3).planning();

      planningMessage.self().should('exist');

      // Wait for the processing state to disappear before continuing
      chat.messagesPanel().processingState().should('not.exist');

      planningMessage.header().contains('All tasks have been completed');
      planningMessage.item(1).icon().should('have.class', 'icon-checkmark');

      chat.console().sendButton().should('be.visible');

      cy.clearLLMResponses();

      // Send multiple messages to expand the chat enough that the last message stays below the
      // viewport even after the planning message collapses
      for (let i = 0; i < 4; i++) {
        cy.enqueueLLMResponse({ text: `Processing request ${ i + 1 }` });

        chat.sendMessage(`Request ${ i + 1 }`);

        const responseMessage = chat.getMessage(5 + (i * 2));

        responseMessage.isCompleted();

        chat.messagesPanel().processingState().should('not.exist');
      }

      planningMessage.toggleCollapseButton().scrollIntoView({ duration: 100 });

      planningMessage.self().should('be.visible');
      chat.messagesPanel().scrollButton().self().should('be.visible');
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessages().last());

      planningMessage.toggleCollapse();

      // Collapse the planning message and verify that its items are hidden
      planningMessage.item(0).self().should('not.exist');
      planningMessage.item(1).self().should('not.exist');

      // Verify that the scroll position has not changed after collapsing the planning message
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessages().last());

      cy.wait(500); // Wait for the pause scroll to settle

      planningMessage.toggleCollapse();

      // Expand the planning message and verify that its items are visible
      planningMessage.item(0).self().should('be.visible');
      planningMessage.item(1).self().should('be.visible');

      // Verify that the scroll position has not changed after expanding the planning message
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessages().last());
    });

    it('it should scroll to bottom on System message', () => {
      HomePagePo.goTo();

      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      // Send multiple messages to expand the chat
      for (let i = 0; i < 2; i++) {
        chat.sendMessage(`Request ${ i + 1 }`);

        const responseMessage = chat.getMessage(3 + (i * 2));

        responseMessage.isCompleted();
      }

      chat.messagesPanel().processingState().should('not.exist');

      // Verify that the request message is not visible and the last message is visible, meaning that the chat has scrolled to the bottom
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessage(2).self());
      chat.messagesPanel().shouldBeScrolledIntoView(chat.getMessage(5).self());

      chat.messagesPanel().scrollButton().checkNotExists();

      chat.messagesPanel().scrollTop();

      // Verify that the last message is not visible
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessage(5).self());
      chat.messagesPanel().scrollButton().self().should('be.visible');

      // Set auto-scroll to ON to send a System message in the chat
      chatMenu.toggleMenu();

      chatMenu.clickOption('Turn Auto-Scroll');

      const systemMessage = chat.getMessage(6);

      chat.messagesPanel().shouldBeScrolledIntoView(systemMessage.self());
    });

    it('it should scroll to bottom on Error message', () => {
      HomePagePo.goTo();

      chat.open();

      const welcomeMessage = chat.getMessage(1);

      welcomeMessage.isCompleted();

      // Send multiple messages to expand the chat
      for (let i = 0; i < 2; i++) {
        chat.sendMessage(`Request ${ i + 1 }`);

        const responseMessage = chat.getMessage(3 + (i * 2));

        responseMessage.isCompleted();
      }

      chat.messagesPanel().processingState().should('not.exist');

      // Verify that the request message is not visible and the last message is visible, meaning that the chat has scrolled to the bottom
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessage(2).self());
      chat.messagesPanel().shouldBeScrolledIntoView(chat.getMessage(5).self());

      chat.messagesPanel().scrollButton().checkNotExists();

      chat.messagesPanel().scrollTop();

      // Verify that the last message is not visible
      chat.messagesPanel().shouldBeScrolledOutOfView(chat.getMessage(5).self());
      chat.messagesPanel().scrollButton().self().should('be.visible');

      cy.deleteRancherAIAgentDeployment();

      const systemErrorMessage = chat.getSystemErrorMessage(1);

      chat.messagesPanel().shouldBeScrolledIntoView(systemErrorMessage.self());
      systemErrorMessage.containsText('Rancher AI Agent pod not found. Please ensure the Rancher AI assistant services are correctly installed and you have the necessary permissions to access it.');

      cy.restoreRancherAIAgentDeployment();
    });

    after(() => {
      cy.login();
      cy.clearLLMResponses();
      cy.cleanChatHistory();
      cy.uninstallUIToolsDefinition();
      cy.clearLocalStorage('rancher-ai-ui*');
    });
  });

  describe('Panels dimension', () => {
    describe('Chat panel', () => {
      beforeEach(() => {
        cy.login();
      });

      it('it should have the correct height', () => {
        HomePagePo.goTo();

        chat.open();

        chat.header().closeButton().should('be.visible');

        chat.console().llmInfo().should('be.visible');
      });

      it('it should have the correct height when Header and Footer banners are visible', () => {
        const globalSettings = new GlobalSettings('_');
        const sideNav = new ProductNavPo();

        globalSettings.goTo();
        globalSettings.waitForPage();

        sideNav.navToSideMenuEntryByLabel('Banners');

        const bannersPage = new RancherSettingsBannersPo();

        bannersPage.addBanners();

        HomePagePo.goTo();

        chat.open();
        chat.isReady();

        chat.header().closeButton().should('be.visible');

        chat.console().llmInfo().should('be.visible');

        globalSettings.goTo();
        globalSettings.waitForPage();

        sideNav.navToSideMenuEntryByLabel('Banners');

        bannersPage.removeBanners();
      });
    });

    describe('History panel', () => {
      it('it should have the correct height', () => {
        HomePagePo.goTo();

        chat.open();
        chat.isReady();

        chat.header().historyButton().click();

        const historyPanel = new HistoryPo();

        historyPanel.self()
          .should('exist')
          .then(($el) => {
            cy.get('.main-layout').then(($mainLayout) => {
              new RancherHeaderPo().self().then(($header) => {
                const panelRect = $el[0].getBoundingClientRect();

                const rancherHeaderRect = $header[0].getBoundingClientRect();
                const rancherMainLayoutRect = $mainLayout[0].getBoundingClientRect();

                // History panel should not extend beyond main layout (+ 10px tolerance)
                expect(panelRect.bottom).to.be.lessThan(rancherHeaderRect.bottom + rancherMainLayoutRect.bottom + 10);
              });
            });
          });
      });

      it('it should have the correct height when Header and Footer banners are visible', () => {
        const globalSettings = new GlobalSettings('_');
        const sideNav = new ProductNavPo();

        globalSettings.goTo();
        globalSettings.waitForPage();

        sideNav.navToSideMenuEntryByLabel('Banners');

        const bannersPage = new RancherSettingsBannersPo();

        bannersPage.addBanners();

        HomePagePo.goTo();

        chat.open();
        chat.isReady();

        chat.header().historyButton().click();

        const historyPanel = new HistoryPo();

        historyPanel.self()
          .should('exist')
          .then(($el) => {
            cy.get('.main-layout').then(($mainLayout) => {
              new RancherHeaderPo().self().then(($header) => {
                const panelRect = $el[0].getBoundingClientRect();

                const rancherHeaderRect = $header[0].getBoundingClientRect();
                const rancherMainLayoutRect = $mainLayout[0].getBoundingClientRect();

                // History panel should not extend beyond main layout (+ 10px tolerance)
                expect(panelRect.bottom).to.be.lessThan(rancherHeaderRect.bottom + rancherMainLayoutRect.bottom + 10);
              });
            });
          });

        globalSettings.goTo();
        globalSettings.waitForPage();

        sideNav.navToSideMenuEntryByLabel('Banners');

        bannersPage.removeBanners();
      });
    });
  });
});
