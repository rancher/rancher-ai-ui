import HomePagePo from '@rancher/cypress/e2e/po/pages/home.po';
import ChatPo from '@/cypress/e2e/po/chat.po';
import { HistoryPo } from '@/cypress/e2e/po/history.po';
import { WorkloadsDeploymentsListPagePo } from '@rancher/cypress/e2e/po/pages/explorer/workloads/workloads-deployments.po';

describe('History Messages', () => {
  const chat = new ChatPo();
  const history = new HistoryPo();

  before(() => {
    cy.login();
    cy.cleanChatHistory();
    cy.installUIToolsDefinition();
  });

  beforeEach(() => {
    cy.login();
    cy.clearLLMResponses();

    HomePagePo.goTo();
  });

  it('It should properly parse messages from history chats', () => {
    // Navigate to deployments page to have context
    const deploymentsListPage = new WorkloadsDeploymentsListPagePo('local', 'apps.deployment' as any);

    deploymentsListPage.goTo();
    deploymentsListPage.waitForPage();

    chat.open();

    let welcomeMessage = chat.getMessage(1);

    welcomeMessage.isCompleted();

    // Create chat to populate history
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
        '<think>',
        'Thin',
        'king about the response',
        '</think>',
        'This is a **bold** text ',
        'and this is an _italic_ text.',
        '<mcp-doclink>https://www.rancher.com/why-rancher</mcp-doclink>',
        '<mcp-doclink>https://www.rancher.com/support/</mcp-doclink>',
        ''
      ],
      uiTools: [
        {
          name: 'suggestions',
          args: {
            suggestion1: 'Show me the resources in local cluster',
            suggestion2: 'Find my deployments',
            suggestion3: 'Analyze the health status of my clusters',
          }
        },
        {
          name: 'explore',
          args: {
            route:   'pods',
            cluster: 'local',
            label:   'View Pods'
          }
        },
        {
          name: 'explore',
          args: {
            route:   'clusters',
            label:   'View Clusters'
          }
        },
        {
          name: 'show-yaml',
          args: {
            yaml:              'apiVersion: v1\nkind: Pod\nmetadata:\n  name: test-pod\n  namespace: default\nspec:\n  containers:\n  - name: test-container\n    image: nginx:stable-alpine3.20-perl\n',
            resourceKind:      'pod',
            resourceName:      'test-pod',
            resourceNamespace: 'default',
            title:             'Pod YAML'
          }
        }
      ]
    });

    chat.sendMessage('Request message.');

    let userMessage = chat.getMessage(2);

    userMessage.containsText('Request message.');
    userMessage.context('local').should('exist');

    const responseMessage = chat.getMessage(3);

    responseMessage.isCompleted();

    // Create a new chat to trigger the history population
    history.open();
    history.createChat();

    welcomeMessage = chat.getMessage(1);

    welcomeMessage.isCompleted();

    // Now open history and select the previous chat
    history.open();
    history.chatItem(0).select();
    chat.isReady();

    // Verify user context tags
    userMessage = chat.getMessage(1);

    userMessage.scrollIntoView();
    userMessage.containsText('Request message.');
    userMessage.context('local').should('exist');

    // Verify that the reponse message is properly parsed
    const historyResponseMessage = chat.getMessage(2);

    // Verify that nothing of the thinking phase is there
    historyResponseMessage.self().should('exist');
    chat.messagesPanel().getThinkingEvents().should('not.exist');
    chat.messagesPanel().haveNoThinking('Thinking about the response');

    // Verify main content
    historyResponseMessage.scrollIntoView();
    historyResponseMessage.containsText('This is a bold text and this is an italic text.');

    // Verify resource actions
    const deployments = [
      'llm-mock',
      'rancher-ai-agent',
      'rancher-mcp-server',
    ];

    deployments.forEach((name) => {
      const btn = historyResponseMessage.resourceButton({ name });

      btn.should('exist');
    });

    // Verify source links
    historyResponseMessage.sourceLink(0).should('contain.text', 'Why Rancher');
    historyResponseMessage.sourceLink(1).should('contain.text', 'Support');

    // Verify UI tools
    historyResponseMessage.tool().suggestions(0).self().scrollIntoView()
      .should('be.visible')
      .and('contain.text', 'Show me the resources in local cluster');
    historyResponseMessage.tool().suggestions(1).self().scrollIntoView()
      .should('be.visible')
      .and('contain.text', 'Find my deployments');
    historyResponseMessage.tool().suggestions(2).self().scrollIntoView()
      .should('be.visible')
      .and('contain.text', 'Analyze the health status of my clusters');
    historyResponseMessage.tool().explore('pods').scrollIntoView().should('be.visible')
      .and('contain.text', 'View Pods');
    historyResponseMessage.tool().explore('clusters').scrollIntoView().should('be.visible')
      .and('contain.text', 'View Clusters');
    historyResponseMessage.tool().showYaml('pod', 'default', 'test-pod')
      .scrollIntoView()
      .should('be.visible')
      .and('contain.text', 'test-pod');
  });

  it('It should properly parse confirmation and cancellation messages', () => {
    chat.open();

    let welcomeMessage = chat.getMessage(1);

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
      text: 'Pod created successfully.'
    });

    chat.sendMessage('Create a pod');

    let confirmationRequestMessage = chat.getMessage(3);

    confirmationRequestMessage.scrollIntoView();
    confirmationRequestMessage.isCompleted();
    confirmationRequestMessage.containsText('Are you sure you want to proceed with this action?');
    confirmationRequestMessage.confirmButton().click();
    confirmationRequestMessage.isConfirmed();

    const resultMessage = chat.getMessage(4);

    resultMessage.isCompleted();
    resultMessage.containsText('Pod created successfully.');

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
      text: 'Pod creation canceled.'
    });

    chat.sendMessage('Create a pod but cancel');

    confirmationRequestMessage = chat.getMessage(6);

    confirmationRequestMessage.scrollIntoView();
    confirmationRequestMessage.isCompleted();
    confirmationRequestMessage.containsText('Are you sure you want to proceed with this action?');
    confirmationRequestMessage.cancelButton().click();
    confirmationRequestMessage.isCanceled();
    confirmationRequestMessage.containsText('Canceled');

    /**
     * The agent does not continue to process the tool action when the confirmation request
     * is canceled, so it doesn't produce a result message in this case.
     */
    // resultMessage.containsText('Pod creation canceled.');

    // Create a new chat to trigger the history population
    history.open();
    history.createChat();

    welcomeMessage = chat.getMessage(1);

    welcomeMessage.isCompleted();

    // Now open history and select the previous chat
    history.open();
    history.chatItem(0).select();
    chat.isReady();

    // Verify confirmation action
    let historyUserMessage = chat.getMessage(1);

    historyUserMessage.scrollIntoView();
    historyUserMessage.containsText('Create a pod');

    const historyConfirmedMessage = chat.getMessage(2);

    historyConfirmedMessage.scrollIntoView();
    historyConfirmedMessage.confirmButton().should('not.exist');
    historyConfirmedMessage.cancelButton().should('not.exist');
    historyConfirmedMessage.isConfirmed();

    const historyResultMessage = chat.getMessage(3);

    historyResultMessage.scrollIntoView();
    historyResultMessage.containsText('Pod created successfully.');

    // Verify cancel action
    historyUserMessage = chat.getMessage(4);

    historyUserMessage.scrollIntoView();
    historyUserMessage.containsText('Create a pod but cancel');

    const historyCanceledMessage = chat.getMessage(5);

    historyCanceledMessage.scrollIntoView();
    historyCanceledMessage.confirmButton().should('not.exist');
    historyCanceledMessage.cancelButton().should('not.exist');
    historyCanceledMessage.isCanceled();
  });

  it('It should show nothing of the thinking phases of the stored messages', () => {
    const agentRow = (row: object) => ({
      role:      'agent',
      agent:     null,
      message:   '',
      tags:      [],
      tools:     [],
      createdAt: '2026-12-30T10:24:00.842Z',
      ...row
    });
    const mcpResponse = '<mcp-response>[{"namespace": "default", "kind": "Pod", "cluster": "local", "name": "nginx", "type": "pod"}]</mcp-response>';
    const confirmation = '<confirmation-response>{"type": "external", "name": "scale", "args": {"replicas": 2}}</confirmation-response>';

    chat.open();
    chat.getMessage(1).isCompleted();

    cy.enqueueLLMResponse({ text: 'One pod.' });
    chat.sendMessage('List the pods');
    chat.getMessage(3).isCompleted();

    history.open();
    history.createChat();
    chat.getMessage(1).isCompleted();

    // The rows of an old chat, as the released AI agent returns them
    cy.intercept('GET', '**/chats/*/messages', [
      agentRow({
        role:    'user',
        message: 'List the pods'
      }),
      agentRow({ message: '<think>Only thoughts.</think>' }),
      agentRow({ message: `${ mcpResponse }<think>First thoughts. <mcp-doclink>https://www.rancher.com/support/</mcp-doclink></think>There is <think>Second thoughts.</think>one pod.<mcp-doclink>https://www.rancher.com/why-rancher</mcp-doclink>` }),
      agentRow({
        message: '<think>Thoughts before the tools.</think>',
        tools:   [{
          toolName: 'suggestions',
          input:    { suggestion1: 'Show the logs of nginx' }
        }]
      }),
      agentRow({
        message:      confirmation,
        confirmation: true
      }),
      agentRow({ message: 'Scaled.<think>Thoughts without an end.' }),
      agentRow({
        message: '<think>Stopped thoughts.',
        stopped: 'message-manual-stop'
      }),
    ]).as('storedMessages');

    history.open();
    history.chatItem(0).select();
    cy.wait('@storedMessages');
    chat.isReady();

    chat.getMessage(1).containsTextValue('List the pods');

    // The row with only thoughts is not there
    chat.getMessage(2).containsTextValue('There is one pod.');
    chat.getMessage(2).resourceButton({ name: 'nginx' }).should('exist');
    chat.getMessage(2).sourceLink(0).should('contain.text', 'Why Rancher');
    chat.getMessage(2).sourceLink(1).should('not.exist');

    chat.messagesPanel().getSuggestion('Show the logs of nginx').should('exist');
    chat.getMessage(4).isConfirmed();
    chat.getMessage(5).containsTextValue('Scaled.');
    chat.getMessage(6).containsTextValue('You stopped the previous response');
    chat.messagesPanel().getMessages().should('have.length', 6);

    chat.messagesPanel().getEvents().should('not.exist');
    chat.messagesPanel().self().should('not.contain.text', 'houghts')
      .and('not.contain.text', '</think>')
      .and('not.contain.text', 'Show Thinking');
  });

  it('It should show nothing of the thinking phase of stopped messages', () => {
    chat.open();

    let welcomeMessage = chat.getMessage(1);

    welcomeMessage.isCompleted();

    cy.enqueueLLMResponse({
      text: [
        '<think>',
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
        ' long thinking',
        '</think>',
        'your response'
      ],
    });
    chat.sendMessage('Let me stop the message');

    const userMessage = chat.getMessage(2);

    userMessage.scrollIntoView();
    userMessage.containsText('Let me stop the message');

    const resultMessage = chat.getMessage(3);

    chat.messagesPanel().getThinkingEvent().self().should('exist');

    chat.console().stopButton().click();

    resultMessage.isCompleted();

    // Create a new chat to trigger the history population
    history.open();
    history.createChat();

    welcomeMessage = chat.getMessage(1);

    welcomeMessage.isCompleted();

    // Now open history and select the previous chat
    history.open();
    history.chatItem(0).select();
    chat.isReady();

    // Only the stop notification follows the request: the answer had only thoughts
    const stopNotificationMessage = chat.getMessage(2);

    stopNotificationMessage.self().should('exist');
    stopNotificationMessage.containsText('You stopped the previous response');

    chat.messagesPanel().getMessages().should('have.length', 2);
    chat.messagesPanel().getThinkingEvents().should('not.exist');
    chat.messagesPanel().haveNoThinking('very very', 'your response');
  });

  it('It should properly parse text content of stopped messages', () => {
    chat.open();

    let welcomeMessage = chat.getMessage(1);

    welcomeMessage.isCompleted();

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
    chat.sendMessage('Let me stop the message');

    const userMessage = chat.getMessage(2);

    userMessage.scrollIntoView();
    userMessage.containsText('Let me stop the message');

    const resultMessage = chat.getMessage(3);

    resultMessage.self().should('exist');

    chat.console().stopButton().click();

    resultMessage.isCompleted();

    // Create a new chat to trigger the history population
    history.open();
    history.createChat();

    welcomeMessage = chat.getMessage(1);

    welcomeMessage.isCompleted();

    // Now open history and select the previous chat
    history.open();
    history.chatItem(0).select();
    chat.isReady();

    // Verify stopped message
    const historyResultMessage = chat.getMessage(2);

    historyResultMessage.self().should('contain.text', 'very');
    historyResultMessage.self().should('not.contain.text', 'long response');

    const stopNotificationMessage = chat.getMessage(3);

    stopNotificationMessage.self().should('exist');
    stopNotificationMessage.containsText('You stopped the previous response');
  });

  after(() => {
    cy.login();
    cy.cleanChatHistory();
    cy.uninstallUIToolsDefinition();
  });
});