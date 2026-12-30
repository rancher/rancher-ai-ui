import { McpAuthenticationResponse } from '../../../../../pkg/rancher-ai-ui/types';
import HomePagePo from '@rancher/cypress/e2e/po/pages/home.po';
import ChatPo from '@/cypress/e2e/po/chat.po';
import { SlidingBadgePo } from '@/cypress/e2e/po/hook.po';
import { harvesterAgentConfig } from '@/cypress/e2e/blueprints/aiAgentConfigs';

const OAUTH2_CHANNEL_NAME = 'oauth_channel';
const OAUTH2_SUCCESS_MESSAGE = 'oauth_success';

// Part of the message sent by the "Ask Liz" button of a cluster in the Home page
const ASK_LIZ_MESSAGE = 'and troubleshoot any problems.';

/**
 * Stubs the OAuth2 popup behavior for testing purposes.
 *
 * Also stores a spy on the popup's close method on the window for later access.
 *
 * if result is 'success'
 *   it simulates a successful OAuth2 authentication
 *   by sending a message to the BroadcastChannel after a short delay.
 *
 * if result is 'failure'
 *   it simulates a failed OAuth2 authentication (no message sent to the BroadcastChannel)
 *   and the popup is closed after a short delay.
 *
 * if result is 'idle'
 *   it returns a popup which stays open, on which no action is taken.
 *
 * if result is 'blocked'
 *   it returns no popup, as when the browser blocks it.
 *
 * @param result - The result of the OAuth2 authentication ('success', 'failure', 'idle', or 'blocked').
 */
function stubOauth2Popup(result: 'success' | 'failure' | 'idle' | 'blocked') {
  cy.window().then((win) => {
    if (result === 'idle' || result === 'blocked') {
      const popup = result === 'idle' ? {
        closed: false,
        close:  () => {}
      } : null;

      cy.stub(win, 'open').as('popupStub').returns(popup);

      return;
    }

    cy.stub(win, 'open').as('popupStub').callsFake(() => {
      if (result === 'success') {
        setTimeout(() => {
          const channel = new BroadcastChannel(OAUTH2_CHANNEL_NAME);

          channel.postMessage({ type: OAUTH2_SUCCESS_MESSAGE });
          channel.close();
        }, 200);
      }

      let closeCalled = false;

      const mockPopup = {
        closed: false,
        close:  () => {
          closeCalled = true;
        }
      };

      // Store close tracking on window
      (win as any).testPopupCloseCalled = () => closeCalled;

      setTimeout(() => {
        mockPopup.closed = true;
      }, 500);

      return mockPopup;
    });
  });
}

/**
 * Stubs the WebSocket send method to intercept messages sent by the main UI.
 * This allows us to verify that the correct messages are sent after OAuth2 authentication.
 *
 * Also stores the WebSocket instance and its send spy on the window for later access.
 *
 * IMPORTANT:
 *   This function should be called before chat opening to ensure that the WebSocket is stubbed
 *   before the WebSocket connection is established.
 */
function stubWebSocketSend() {
  cy.window().then((win) => {
    const OriginalWebSocket = win.WebSocket;

    cy.stub(win, 'WebSocket').callsFake((url, protocols) => {
      const wsInstance = new OriginalWebSocket(url, protocols);

      const wsSpy = cy.spy(wsInstance, 'send');

      (win as any).testWebSocket = wsInstance;
      (win as any).testWsSpy = wsSpy;

      wsSpy.as('wsSend');

      (win as any).testOnWebSocket?.(wsInstance);

      return wsInstance;
    });
  });
}

/**
 * Simulates the agent waiting for the answer to its OAuth2 request.
 *
 * The llm mock service streams the authentication request as message content: the agent closes the response right after it,
 * but it does not wait for the answer and would take it as a new prompt.
 *
 * if agent is 'current'
 *   the response is closed right after the request, and nothing follows a cancel.
 *
 * if agent is 'released' (v1.2.0)
 *   the response is held open until the request is canceled. After a sign-in it stays open: the test delivers the rest of it.
 *
 * The first answer is consumed here, as the waiting agent does. A second one would reach the agent as a prompt.
 * All the answers are stored on the window for later access.
 *
 * IMPORTANT:
 *   This function should be called after the chat is opened (WebSocket connected) and before the authentication request is received.
 */
function simulateAgentAwaitingAuthentication(agent: 'current' | 'released' = 'current') {
  cy.window().then((win) => {
    awaitAuthentication(win, (win as any).testWebSocket, agent);
  });
}

function awaitAuthentication(win: any, ws: any, agent: 'current' | 'released' = 'current') {
  const onmessage = ws.onmessage;
  const send = ws.send;
  const answers: string[] = [];

  let awaitingAuthentication = false;
  let heldMessageEnd: MessageEvent | null = null;

  win.testAuthenticationAnswers = answers;
  win.testAuthenticationMessageEnded = false;

  ws.onmessage = (event: MessageEvent) => {
    if (typeof event.data === 'string' && event.data.startsWith('<authentication>')) {
      awaitingAuthentication = true;
    } else if (awaitingAuthentication && event.data === '</message>') {
      win.testAuthenticationMessageEnded = true;

      if (agent === 'released') {
        heldMessageEnd = event;

        return;
      }
    }

    return onmessage.call(ws, event);
  };

  ws.send = (value: string) => {
    if (value === McpAuthenticationResponse.Cancel || value === McpAuthenticationResponse.Continue) {
      answers.push(value);

      if (awaitingAuthentication) {
        awaitingAuthentication = false;

        if (heldMessageEnd && value === McpAuthenticationResponse.Cancel) {
          onmessage.call(ws, heldMessageEnd);
          heldMessageEnd = null;
        }

        return;
      }
    }

    return send.call(ws, value);
  };
}

/**
 * Simulates, on the next connections, a single agent which needs OAuth2: the agent opens the chat with its request.
 *
 * IMPORTANT:
 *   This function should be called after stubWebSocketSend and before the connection is established.
 */
function simulateAgentOpeningWithAuthentication(agentName: string, authentication: string) {
  cy.window().then((win: any) => {
    // Registered before the handler of the chat, which may send a message as the connection opens
    win.testOnWebSocket = (ws: any) => ws.addEventListener('open', () => {
      awaitAuthentication(win, ws);

      const onmessage = ws.onmessage;

      ws.onmessage = async(event: MessageEvent) => {
        if (typeof event.data !== 'string' || !event.data.startsWith('<chat-metadata>')) {
          return onmessage.call(ws, event);
        }

        const metadata = {
          ...JSON.parse(event.data.replace(/<\/?chat-metadata>/g, '')),
          agents: [{
            name:        agentName,
            status:      'active',
            description: 'needs_oauth2'
          }]
        };

        for (const data of [`<chat-metadata>${ JSON.stringify(metadata) }</chat-metadata>`, '<message>', authentication, '</message>']) {
          await onmessage.call(ws, {
            data,
            target: ws
          });
        }
      };
    });
  });
}

/**
 * Clicks the "Ask Liz" button of the first cluster in the Home page.
 */
function askLizFromPage() {
  const statusColumn = new HomePagePo().list().resourceTable().sortableTable()
    .row(0)
    .column(0);

  new SlidingBadgePo(statusColumn).click();
}

/**
 * Delivers the chunks to the chat through its open websocket, as if the agent had streamed them.
 * The websocket is the target of the events, as the chat sends its answers to it.
 */
function receiveFromAgent(chunks: string[]) {
  cy.window().then(async(win: any) => {
    const ws = win.testWebSocket;

    for (const data of chunks) {
      await ws.onmessage({
        data,
        target: ws
      });
    }
  });
}

/**
 * Clicks as the browser does: a disabled button gets no event, unlike with click({ force: true }).
 */
function nativeClick(el: Cypress.Chainable<any>) {
  el.then(($el) => {
    $el[0].click();
  });
}

describe('Multi Agent OAuth2 Authentication', () => {
  const chat = new ChatPo();

  const defaultAgent = {
    name:        'rancher',
    displayName: 'Rancher',
    description: 'Rancher built-in agent',
  };

  const customAgent = {
    name:        'harvester',
    displayName: 'Harvester',
    description: 'Harvester custom agent',
  };

  const popupUrl = 'https://suse.com';
  const oauth2Response = `<authentication>{"type": "oauth2", "url": "${ popupUrl }", "agent": "${ defaultAgent.name }"}</authentication>`;

  const plan = `<plan>${ JSON.stringify({
    tasks: [{
      task:           'add 2 and 3',
      additionalInfo: '',
      status:         'in_progress',
      agent:          defaultAgent.name
    }],
    approval:      true,
    status:        'in_progress',
    awaitingInput: false
  }) }</plan>`;

  before(() => {
    cy.login();
    // Create a custom agent config to enable multi-agent switching
    cy.createAgentConfig(harvesterAgentConfig);
    cy.cleanChatHistory();
  });

  beforeEach(() => {
    cy.login();
    cy.clearLLMResponses();

    HomePagePo.goTo();

    stubWebSocketSend();

    chat.open();

    const welcomeMessage = chat.getMessage(1);

    welcomeMessage.isCompleted();
  });

  it('It should confirm authentication request with success when agent selection is manual', () => {
    stubOauth2Popup('success');

    const selectAgent = chat.console().selectAgent();

    selectAgent.self().contains('Adaptive Agent(s) Selection');

    selectAgent.open();

    const item = selectAgent.agentItem(customAgent.name);

    item.select();

    selectAgent.self().contains(customAgent.displayName);

    cy.enqueueLLMResponse({ text: oauth2Response });

    chat.sendMessage('Request message.');

    const authRequestMessage = chat.getMessage(4);

    authRequestMessage.agentSelectionLabel().contains(`Agent: ${ defaultAgent.displayName }`);
    authRequestMessage.containsText('The tool you have selected requires authentication');

    authRequestMessage.confirmButton().click();

    authRequestMessage.isConfirmed({ withLabel: 'Authentication window opened' });

    // Verify that the popup was opened
    cy.get('@popupStub').should('be.calledOnce');
    cy.get('@popupStub').should('be.calledWithMatch', popupUrl);

    // Verify that the WebSocket send method was called with the expected message after receving the OAuth2 success message from the popup
    cy.get('@wsSend').should('be.calledWithMatch', McpAuthenticationResponse.Continue);
  });

  it('It should confirm authentication request with failure when agent selection is manual', () => {
    stubOauth2Popup('failure');

    const selectAgent = chat.console().selectAgent();

    selectAgent.self().contains('Adaptive Agent(s) Selection');

    selectAgent.open();

    const item = selectAgent.agentItem(customAgent.name);

    item.select();

    selectAgent.self().contains(customAgent.displayName);

    cy.enqueueLLMResponse({ text: oauth2Response });

    chat.sendMessage('Request message.');

    const authRequestMessage = chat.getMessage(4);

    authRequestMessage.agentSelectionLabel().contains(`Agent: ${ defaultAgent.displayName }`);
    authRequestMessage.containsText('The tool you have selected requires authentication');

    authRequestMessage.confirmButton().click();

    // The popup is closed without signing in
    authRequestMessage.isCanceled();

    // Verify that the popup was opened
    cy.get('@popupStub').should('be.calledOnce');
    cy.get('@popupStub').should('be.calledWithMatch', popupUrl);

    // Verify that the WebSocket send method was called with the expected message after the popup is closed without sending the OAuth2 success message
    cy.get('@wsSend').should('be.calledWithMatch', McpAuthenticationResponse.Cancel);
  });

  it('It should cancel authentication request when agent selection is manual', () => {
    stubOauth2Popup('idle');

    const selectAgent = chat.console().selectAgent();

    selectAgent.self().contains('Adaptive Agent(s) Selection');

    selectAgent.open();

    const item = selectAgent.agentItem(customAgent.name);

    item.select();

    selectAgent.self().contains(customAgent.displayName);

    cy.enqueueLLMResponse({ text: oauth2Response });

    chat.sendMessage('Request message.');

    const authRequestMessage = chat.getMessage(4);

    authRequestMessage.agentSelectionLabel().contains(`Agent: ${ defaultAgent.displayName }`);
    authRequestMessage.containsText('The tool you have selected requires authentication');

    authRequestMessage.cancelButton().click();

    authRequestMessage.isCanceled();

    // Verify that the popup was not opened
    cy.get('@popupStub').should('not.be.called');

    // Verify that the WebSocket send method was called with the expected message after cancel is clicked
    cy.get('@wsSend').should('be.calledWithMatch', McpAuthenticationResponse.Cancel);
  });

  it('It should confirm authentication request with success when agent selection is adaptive', () => {
    stubOauth2Popup('success');

    const selectAgent = chat.console().selectAgent();

    selectAgent.self().contains('Adaptive Agent(s) Selection');

    cy.enqueueLLMResponse({
      agentResponses: [{ agent: defaultAgent.name }],
      text:           oauth2Response
    });

    chat.sendMessage('Request message.');

    const authRequestMessage = chat.getMessage(4);

    authRequestMessage.agentSelectionLabel().contains(`Agent: ${ defaultAgent.displayName }`);
    authRequestMessage.containsText('The tool you have selected requires authentication');

    authRequestMessage.confirmButton().click();

    authRequestMessage.isConfirmed({ withLabel: 'Authentication window opened' });

    // Verify that the popup was opened
    cy.get('@popupStub').should('be.calledOnce');
    cy.get('@popupStub').should('be.calledWithMatch', popupUrl);

    // Verify that the WebSocket send method was called with the expected message after receving the OAuth2 success message from the popup
    cy.get('@wsSend').should('be.calledWithMatch', McpAuthenticationResponse.Continue);
  });

  it('It should confirm authentication request with failure when agent selection is adaptive', () => {
    stubOauth2Popup('failure');

    const selectAgent = chat.console().selectAgent();

    selectAgent.self().contains('Adaptive Agent(s) Selection');

    cy.enqueueLLMResponse({
      agentResponses: [{ agent: defaultAgent.name }],
      text:           oauth2Response
    });

    chat.sendMessage('Request message.');

    const authRequestMessage = chat.getMessage(4);

    authRequestMessage.agentSelectionLabel().contains(`Agent: ${ defaultAgent.displayName }`);
    authRequestMessage.containsText('The tool you have selected requires authentication');

    authRequestMessage.confirmButton().click();

    // The popup is closed without signing in
    authRequestMessage.isCanceled();

    // Verify that the popup was opened
    cy.get('@popupStub').should('be.calledOnce');
    cy.get('@popupStub').should('be.calledWithMatch', popupUrl);

    // Verify that the WebSocket send method was called with the expected message after the popup is closed without sending the OAuth2 success message
    cy.get('@wsSend').should('be.calledWithMatch', McpAuthenticationResponse.Cancel);
  });

  it('It should cancel authentication request when agent selection is adaptive', () => {
    stubOauth2Popup('idle');

    const selectAgent = chat.console().selectAgent();

    selectAgent.self().contains('Adaptive Agent(s) Selection');

    cy.enqueueLLMResponse({ text: oauth2Response });

    chat.sendMessage('Request message.');

    const authRequestMessage = chat.getMessage(4);

    authRequestMessage.agentSelectionLabel().contains(`Agent: ${ defaultAgent.displayName }`);
    authRequestMessage.containsText('The tool you have selected requires authentication');

    authRequestMessage.cancelButton().click();

    authRequestMessage.isCanceled();

    // Verify that the popup was not opened
    cy.get('@popupStub').should('not.be.called');

    // Verify that the WebSocket send method was called with the expected message after cancel is clicked
    cy.get('@wsSend').should('be.calledWithMatch', McpAuthenticationResponse.Cancel);
  });

  function requestAuthentication() {
    cy.enqueueLLMResponse({ text: oauth2Response });

    chat.sendMessage('Request message.');

    const authRequestMessage = chat.getMessage(4);

    authRequestMessage.containsTextValue('The tool you have selected requires authentication');

    // The agent sends nothing between the request and the end of its message: the frames delivered by a test come after it
    cy.window().its('testAuthenticationMessageEnded').should('equal', true);

    return authRequestMessage;
  }

  function checkLocked() {
    chat.messagesPanel().processingState('Awaiting authentication').should('be.visible');

    chat.console().textarea().should('be.disabled');
    chat.console().stopButton().should('not.exist');
    chat.console().sendButton().should('exist');
  }

  function checkNewMessageIsAnswered(messageId = 5) {
    chat.messagesPanel().processingState('Awaiting authentication').should('not.exist');
    chat.console().stopButton().should('not.exist');

    cy.enqueueLLMResponse({ text: 'Response to the new message.' });

    chat.sendMessage('New message.');

    chat.getMessage(messageId).containsText('New message.');

    const responseMessage = chat.getMessage(messageId + 1);

    responseMessage.containsText('Response to the new message.');
    responseMessage.isCompleted();
  }

  (['current', 'released'] as const).forEach((agent) => {
    it(`It should keep the chat locked until the authentication request is dismissed - ${ agent } agent`, () => {
      stubOauth2Popup('idle');
      simulateAgentAwaitingAuthentication(agent);

      const authRequestMessage = requestAuthentication();

      checkLocked();

      authRequestMessage.cancelButton().click();

      authRequestMessage.isCanceled();
      authRequestMessage.confirmButton().should('not.exist');

      checkNewMessageIsAnswered();

      cy.window().its('testAuthenticationAnswers').should('deep.equal', [McpAuthenticationResponse.Cancel]);
    });
  });

  it('It should not send a suggestion, a previous message or the stop of a plan while the authentication request is pending', () => {
    const suggestion = 'Show me the pods';
    const suggestions = `<ui-tools>${ JSON.stringify([{
      toolName: 'suggestions',
      input:    { suggestion1: suggestion }
    }]) }</ui-tools>`;

    simulateAgentAwaitingAuthentication();

    cy.enqueueLLMResponse({ text: 'Response message.' });

    chat.sendMessage('Request message.');

    const userMessage = chat.getMessage(2);
    const editButton = () => userMessage.self().find('[data-testid="rancher-ai-ui-bubble-btn-icon-edit"]');
    const resendButton = () => userMessage.self().find('[data-testid="rancher-ai-ui-bubble-btn-icon-backup"]');

    chat.getMessage(3).isCompleted();

    receiveFromAgent(['<message>', 'Suggestions.', suggestions, '</message>']);
    receiveFromAgent(['<message>', plan, '</message>']);

    const suggestionButton = () => chat.getMessage(4).tool().suggestions(0).label()
      .contains(suggestion);
    const cancelRunningButton = () => chat.getMessage(5).planning().cancelRunningButton();

    suggestionButton().should('exist');
    cancelRunningButton().should('be.enabled');
    editButton().should('exist');
    resendButton().should('exist');

    receiveFromAgent(['<message>', oauth2Response, '</message>']);

    // The message 6 is the response closed right after the request
    const authRequestMessage = chat.getMessage(7);

    authRequestMessage.containsTextValue('The tool you have selected requires authentication');

    checkLocked();

    cy.window().then((win) => {
      (win as any).testWsSpy.resetHistory();
    });

    editButton().should('not.exist');
    resendButton().should('not.exist');
    cancelRunningButton().should('be.disabled');

    nativeClick(cancelRunningButton());
    nativeClick(suggestionButton());

    chat.getMessage(8).checkNotExists();
    checkLocked();

    cy.get('@wsSend').should('not.be.called');
    cy.window().its('testAuthenticationAnswers').should('deep.equal', []);

    // The sticky plan could cover the button at the top of the chat
    authRequestMessage.cancelButton().click({ scrollBehavior: 'center' });

    authRequestMessage.isCanceled();

    // The plan is over with its sign-in
    cancelRunningButton().should('not.exist');
    chat.getMessage(5).planning().status().contains('Canceled');

    // Everything else is available again once the request has ended
    editButton().should('exist');
    resendButton().should('exist');

    cy.enqueueLLMResponse({ text: 'Response to the suggestion.' });

    nativeClick(suggestionButton());

    chat.getMessage(8).containsTextValue(suggestion);

    const responseMessage = chat.getMessage(9);

    responseMessage.containsTextValue('Response to the suggestion.');
    responseMessage.isCompleted();

    cy.window().its('testAuthenticationAnswers').should('deep.equal', [McpAuthenticationResponse.Cancel]);
  });

  it('It should show a plan as failed when the authentication fails, and give the next plan its own card', () => {
    simulateAgentAwaitingAuthentication();

    cy.enqueueLLMResponse({ text: 'Response message.' });

    chat.sendMessage('Request message.');

    chat.getMessage(3).isCompleted();

    receiveFromAgent(['<message>', plan, '</message>']);

    const planning = () => chat.getMessage(4).planning();

    planning().cancelRunningButton().should('be.enabled');

    receiveFromAgent(['<message>', oauth2Response, '</message>']);

    checkLocked();

    receiveFromAgent([
      '<message>',
      '<auth-error>{"message": "OAuth2 authentication failed"}</auth-error>',
      '</message>'
    ]);

    // The messages 5 and 7 are the responses opened for the request (6) and for the error (8)
    chat.getMessage(6).isCanceled();
    chat.getMessage(8).containsTextValue('OAuth2 authentication failed');

    planning().status().should('contain.text', 'Execution failed');
    planning().cancelRunningButton().should('not.exist');

    receiveFromAgent(['<message>', plan, '</message>']);

    chat.getMessage(9).planning().self().should('exist');
    chat.getMessage(9).planning().cancelRunningButton().should('be.enabled');
    planning().self().should('contain.text', 'Execution failed');

    cy.window().its('testAuthenticationAnswers').should('deep.equal', []);
  });

  it('It should put a message from a Rancher page in the console input when the user signs in', () => {
    stubOauth2Popup('success');
    simulateAgentAwaitingAuthentication();

    const authRequestMessage = requestAuthentication();

    cy.window().then((win) => {
      (win as any).testWsSpy.resetHistory();
    });

    askLizFromPage();

    checkLocked();
    chat.getMessage(5).checkNotExists();

    authRequestMessage.confirmButton().click();

    cy.window().its('testAuthenticationAnswers').should('deep.equal', [McpAuthenticationResponse.Continue]);
    chat.console().textarea().should('contain.value', ASK_LIZ_MESSAGE);

    receiveFromAgent(['<message>', 'The sum is 5.', '</message>']);

    const responseMessage = chat.getMessage(5);

    responseMessage.containsTextValue('The sum is 5.');
    responseMessage.isCompleted();

    chat.getMessage(6).checkNotExists();
    chat.console().textarea().should('contain.value', ASK_LIZ_MESSAGE);
    cy.window().its('testWsSpy').should('not.be.called');
  });

  it('It should send a message from a Rancher page once when the authentication request is dismissed', () => {
    simulateAgentAwaitingAuthentication();

    const authRequestMessage = requestAuthentication();

    cy.window().then((win) => {
      (win as any).testWsSpy.resetHistory();
    });

    askLizFromPage();

    checkLocked();
    chat.getMessage(5).checkNotExists();
    cy.window().its('testWsSpy').should('not.be.called');

    cy.enqueueLLMResponse({ text: 'Response to the page.' });

    authRequestMessage.cancelButton().click();

    chat.getMessage(5).containsTextValue(ASK_LIZ_MESSAGE);

    const responseMessage = chat.getMessage(6);

    responseMessage.containsTextValue('Response to the page.');
    responseMessage.isCompleted();

    chat.console().textarea().should('have.value', '');
    cy.window().its('testWsSpy').should('be.calledOnce');
    cy.window().its('testAuthenticationAnswers').should('deep.equal', [McpAuthenticationResponse.Cancel]);
  });

  it('It should keep the chat locked while the authentication window is open', () => {
    stubOauth2Popup('idle');
    simulateAgentAwaitingAuthentication();

    const authRequestMessage = requestAuthentication();

    authRequestMessage.confirmButton().click();

    authRequestMessage.isConfirmed({ withLabel: 'Authentication window opened' });

    checkLocked();

    cy.window().its('testAuthenticationAnswers').should('deep.equal', []);
  });

  it('It should continue in the same message after the sign-in - released agent', () => {
    stubOauth2Popup('success');
    simulateAgentAwaitingAuthentication('released');

    const authRequestMessage = requestAuthentication();

    checkLocked();

    authRequestMessage.confirmButton().click();

    cy.window().its('testAuthenticationAnswers').should('deep.equal', [McpAuthenticationResponse.Continue]);

    receiveFromAgent(['The sum is 5.', '</message>']);

    const responseMessage = chat.getMessage(3);

    responseMessage.containsText('The sum is 5.');
    responseMessage.isCompleted();

    checkNewMessageIsAnswered();
  });

  it('It should end the authentication request without an answer when the authentication fails on the agent side', () => {
    simulateAgentAwaitingAuthentication();

    const authRequestMessage = requestAuthentication();

    checkLocked();

    receiveFromAgent([
      '<message>',
      '<auth-error>{"message": "OAuth2 authentication failed"}</auth-error>',
      '</message>'
    ]);

    // The message 5 is the response opened for the error
    chat.getMessage(6).containsTextValue('OAuth2 authentication failed');

    authRequestMessage.isCanceled();
    authRequestMessage.confirmButton().should('not.exist');
    authRequestMessage.cancelButton().should('not.exist');

    checkNewMessageIsAnswered(7);

    cy.window().its('testAuthenticationAnswers').should('deep.equal', []);
  });

  ([
    ['blocked by the browser', 'blocked', 'current'],
    ['blocked by the browser', 'blocked', 'released'],
    ['closed without signing in', 'failure', 'current'],
  ] as const).forEach(([description, result, agent]) => {
    it(`It should cancel the authentication request once when the window is ${ description } - ${ agent } agent`, () => {
      stubOauth2Popup(result);
      simulateAgentAwaitingAuthentication(agent);

      const authRequestMessage = requestAuthentication();

      authRequestMessage.confirmButton().click();

      authRequestMessage.isCanceled();

      // Wait for the check of the closed window (every 500ms), which must not cancel again
      cy.wait(1100);

      // No extra answer in the chat
      chat.getMessage(5).checkNotExists();
      authRequestMessage.isCanceled();

      checkNewMessageIsAnswered();

      cy.window().its('testAuthenticationAnswers').should('deep.equal', [McpAuthenticationResponse.Cancel]);
    });
  });

  it('It should keep the authentication request pending when the chat is closed and opened again', () => {
    stubOauth2Popup('idle');
    simulateAgentAwaitingAuthentication();

    const authRequestMessage = requestAuthentication();

    chat.close();
    chat.open();

    checkLocked();

    authRequestMessage.cancelButton().click();

    authRequestMessage.isCanceled();

    cy.window().its('testAuthenticationAnswers').should('deep.equal', [McpAuthenticationResponse.Cancel]);
  });

  it('It should end an authentication request never opened by the user when connection is lost', () => {
    simulateAgentAwaitingAuthentication();

    const authRequestMessage = requestAuthentication();

    cy.window().then((win) => {
      (win as any).testWebSocket.close();
    });

    authRequestMessage.isCanceled();
    authRequestMessage.confirmButton().should('not.exist');
    authRequestMessage.cancelButton().should('not.exist');

    cy.window().its('testAuthenticationAnswers').should('deep.equal', []);
  });

  it('It should show an error and cancel an authentication request with an invalid url', () => {
    simulateAgentAwaitingAuthentication();

    cy.enqueueLLMResponse({ text: oauth2Response.replace('https:', 'http:') });

    chat.sendMessage('Request message.');

    chat.getMessage(4).containsTextValue('Invalid authentication request metadata');

    checkNewMessageIsAnswered();

    cy.window().its('testAuthenticationAnswers').should('deep.equal', [McpAuthenticationResponse.Cancel]);
  });

  it('It should abort pending authentication requests when connection is lost', () => {
    stubOauth2Popup('success');

    const selectAgent = chat.console().selectAgent();

    selectAgent.open();

    const item = selectAgent.agentItem(customAgent.name);

    item.select();

    selectAgent.self().contains(customAgent.displayName);

    cy.enqueueLLMResponse({ text: oauth2Response });

    chat.sendMessage('Request message.');

    const authRequestMessage = chat.getMessage(4);

    authRequestMessage.agentSelectionLabel().contains(`Agent: ${ defaultAgent.displayName }`);
    authRequestMessage.containsText('The tool you have selected requires authentication');

    // Reset spy before clicking confirm
    cy.window().then((win) => {
      (win as any).testWsSpy.resetHistory();
    });

    authRequestMessage.confirmButton().click();

    authRequestMessage.isConfirmed({ withLabel: 'Authentication window opened' });

    // Simulate connection loss by closing the WebSocket
    cy.window().then((win) => {
      (win as any).testWebSocket.close();
    });

    // Wait for the connection loss to be processed (> 200ms delay in the stubbed popup)
    cy.wait(300);

    // Verify that the popup was opened
    cy.get('@popupStub').should('be.calledOnce');
    cy.get('@popupStub').should('be.calledWithMatch', popupUrl);

    // Verify popup has been closed
    cy.window().then((win) => {
      // eslint-disable-next-line @typescript-eslint/no-unused-expressions
      expect((win as any).testPopupCloseCalled()).to.be.true;
    });

    // Verify that the WebSocket send method was not called after connection loss
    cy.get('@wsSend').should('not.be.called');
  });

  it('It should abort pending authentication requests when closing the chat panel', () => {
    stubOauth2Popup('failure');

    const selectAgent = chat.console().selectAgent();

    selectAgent.open();

    const item = selectAgent.agentItem(customAgent.name);

    item.select();

    selectAgent.self().contains(customAgent.displayName);

    cy.enqueueLLMResponse({ text: oauth2Response });

    chat.sendMessage('Request message.');

    const authRequestMessage = chat.getMessage(4);

    authRequestMessage.agentSelectionLabel().contains(`Agent: ${ defaultAgent.displayName }`);
    authRequestMessage.containsText('The tool you have selected requires authentication');

    // Reset spy before clicking confirm
    cy.window().then((win) => {
      (win as any).testWsSpy.resetHistory();
    });

    authRequestMessage.confirmButton().click();

    authRequestMessage.isConfirmed({ withLabel: 'Authentication window opened' });

    chat.close();

    // Wait for the normal success message (> 200ms delay in the stubbed popup) to proof that the popup was closed due to the chat panel being closed and not due to the normal success message.
    cy.wait(300);

    // Verify that the popup was opened
    cy.get('@popupStub').should('be.calledOnce');
    cy.get('@popupStub').should('be.calledWithMatch', popupUrl);

    // Verify popup has been closed
    cy.window().then((win) => {
      // eslint-disable-next-line @typescript-eslint/no-unused-expressions
      expect((win as any).testPopupCloseCalled()).to.be.true;
    });

    // Verify that the WebSocket send method was called with Cancel after closing the chat
    cy.get('@wsSend').should('be.calledWithMatch', McpAuthenticationResponse.Cancel);
  });

  after(() => {
    cy.deleteAgentConfig(harvesterAgentConfig);
    cy.cleanChatHistory();
    cy.clearLLMResponses();
  });
});

describe('Multi Agent OAuth2 Authentication at the chat opening', () => {
  const chat = new ChatPo();

  const agentName = 'rancher';
  const authentication = `<authentication>{"type": "oauth2", "url": "https://suse.com", "agent": "${ agentName }"}</authentication>`;

  before(() => {
    cy.login();
    cy.cleanChatHistory();
  });

  beforeEach(() => {
    cy.login();
    cy.clearLLMResponses();

    HomePagePo.goTo();

    stubWebSocketSend();
  });

  function loseConnection() {
    chat.open();
    chat.getMessage(1).isCompleted();
    chat.isReady();

    cy.window().then((win) => {
      (win as any).testWebSocket.close();
    });

    chat.isNotReady();
  }

  // The message 2 is the response closed right after the request
  function checkRequestIsPending() {
    const authRequestMessage = chat.getMessage(3);

    authRequestMessage.containsTextValue('The tool you have selected requires authentication');

    chat.messagesPanel().processingState('Awaiting authentication').should('be.visible');
    chat.console().textarea().should('be.disabled');
    chat.getMessage(4).checkNotExists();

    cy.window().its('testWsSpy').should('not.be.called');
    cy.window().its('testAuthenticationAnswers').should('deep.equal', []);

    return authRequestMessage;
  }

  function checkMessageIsSentOnce(messageId: number, text: string) {
    chat.getMessage(messageId).containsTextValue(text);

    const responseMessage = chat.getMessage(messageId + 1);

    responseMessage.containsTextValue('Response to the waiting message.');
    responseMessage.isCompleted();

    chat.console().textarea().should('have.value', '');
    cy.window().its('testWsSpy').should('be.calledOnce');
  }

  it('It should send a message from a Rancher page once after the sign-in when the chat is closed', () => {
    stubOauth2Popup('success');
    simulateAgentOpeningWithAuthentication(agentName, authentication);

    askLizFromPage();

    const authRequestMessage = checkRequestIsPending();

    cy.enqueueLLMResponse({ text: 'Response to the waiting message.' });

    authRequestMessage.confirmButton().click();

    cy.window().its('testAuthenticationAnswers').should('deep.equal', [McpAuthenticationResponse.Continue]);
    cy.window().its('testWsSpy').should('not.be.called');

    // The empty message 4 ends the opening
    receiveFromAgent(['<message>', '</message>']);

    checkMessageIsSentOnce(5, ASK_LIZ_MESSAGE);
  });

  ([
    ['a message from a Rancher page', 'open', askLizFromPage, ASK_LIZ_MESSAGE],
    ['a message from a Rancher page', 'closed', askLizFromPage, ASK_LIZ_MESSAGE],
    ['a typed message', 'open', () => chat.sendMessage('Typed message.'), 'Typed message.'],
  ] as const).forEach(([description, panel, send, text]) => {
    it(`It should send ${ description } once after a cancel when the connection was lost and the chat is ${ panel }`, () => {
      loseConnection();

      if (panel === 'closed') {
        chat.close();
      }

      simulateAgentOpeningWithAuthentication(agentName, authentication);

      send();

      const authRequestMessage = checkRequestIsPending();

      cy.enqueueLLMResponse({ text: 'Response to the waiting message.' });

      authRequestMessage.cancelButton().click();

      checkMessageIsSentOnce(4, text);

      cy.window().its('testAuthenticationAnswers').should('deep.equal', [McpAuthenticationResponse.Cancel]);
    });
  });

  after(() => {
    cy.cleanChatHistory();
    cy.clearLLMResponses();
  });
});
