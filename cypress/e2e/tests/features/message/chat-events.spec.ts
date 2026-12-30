import HomePagePo from '@rancher/cypress/e2e/po/pages/home.po';
import ChatPo from '@/cypress/e2e/po/chat.po';
import ChatPanelMenuPo from '@/cypress/e2e/po/chat-panel-menu.po';

const getSocket = (win: any) => win.$globalApp.$store.getters['rancher-ai-ui/connection/ws'];

/**
 * Deliver the given data to the chat as if it came from the agent, through the chat's open socket
 */
function receiveFromAgent(chunks: string[]) {
  cy.window().then(async(win: any) => {
    const ws = getSocket(win);

    for (const data of chunks) {
      const event = new MessageEvent('message', { data });

      // The chat answers on the socket of the event, e.g. after a sign-in
      Object.defineProperty(event, 'target', { value: ws });

      await ws.onmessage(event);
    }
  });
}

/**
 * Send a request that never reaches the agent: only the simulated frames answer it
 */
function sendSimulatedRequest(chat: ChatPo, request = 'List the pods', messageId = 2) {
  cy.window().then((win) => {
    cy.stub(getSocket(win), 'send').as('wsSend');
  });

  chat.sendMessage(request);
  chat.getMessage(messageId).containsTextValue(request);
}

/**
 * Stub the sign-in window, where the user signs in successfully
 */
function stubSignIn() {
  cy.window().then((win) => {
    cy.stub(win, 'open').callsFake(() => {
      setTimeout(() => {
        const channel = new BroadcastChannel('oauth_channel');

        channel.postMessage({ type: 'oauth_success' });
        channel.close();
      }, 200);

      return {
        closed: false,
        close:  () => {}
      };
    });
  });
}

const start = (event: object) => `<processing-subagent-start>${ JSON.stringify(event) }</processing-subagent-start>`;
const end = (event: object) => `<processing-subagent-end>${ JSON.stringify(event) }</processing-subagent-end>`;

const agentEvent = {
  id:        'e1',
  type:      'agent',
  name:      'rancher',
  query:     'List the pods',
  startedAt: '2026-12-30T09:54:38.533Z'
};
const toolEvent = {
  id:        'e2',
  type:      'tool',
  name:      'rancher',
  tool:      'listPods',
  startedAt: '2026-12-30T09:54:39.539Z'
};
const uiToolsEvent = {
  id:        'e3',
  type:      'ui-tools',
  name:      '',
  startedAt: '2026-12-30T09:54:43.581Z'
};

const mcpResponse = '<mcp-response>[{"namespace": "default", "kind": "Pod", "cluster": "local", "name": "nginx", "type": "pod"}]</mcp-response>';
const authentication = '<authentication>{"type": "oauth2", "url": "https://idp.example/authorize", "agent": "fleet"}</authentication>';

describe('Chat Events', () => {
  const chat = new ChatPo();

  beforeEach(() => {
    cy.login();
    cy.cleanChatHistory();

    HomePagePo.goTo();

    chat.open();
    chat.isReady();

    // No request is sent to the agent: the simulated frames are the only ones after the welcome message
    chat.getMessage(1).isCompleted();
  });

  it('It should show a different icon for agents, tools and UI tools', () => {
    receiveFromAgent([
      '<message>',
      start(agentEvent),
      start(toolEvent),
      end({
        ...toolEvent,
        durationMs: 830
      }),
      end({
        ...agentEvent,
        durationMs: 4230,
        tokens:     220
      }),
      'There is one pod.',
      start(uiToolsEvent),
      end({
        ...uiToolsEvent,
        durationMs: 1200,
        tokens:     320
      }),
      '</message>'
    ]);

    chat.getMessage(2).isCompleted();

    chat.messagesPanel().getEvent('e1').icon().should('have.class', 'icon-ai');
    chat.messagesPanel().getEvent('e2').icon().should('have.class', 'icon-terminal');
    chat.messagesPanel().getEvent('e3').icon().should('have.class', 'icon-application');
  });

  it('It should show the full titles when the row has room for them', () => {
    receiveFromAgent([
      '<message>',
      start(agentEvent),
      end({
        ...agentEvent,
        durationMs: 4230
      }),
      'There is one pod.',
      start(uiToolsEvent),
      end({
        ...uiToolsEvent,
        durationMs: 1200
      }),
      '</message>'
    ]);

    chat.getMessage(2).isCompleted();

    ['e1', 'e3'].forEach((id) => {
      chat.messagesPanel().getEvent(id).title().should(($title) => {
        expect($title[0].clientWidth).to.be.greaterThan(0);
        expect($title[0].scrollWidth).to.be.at.most($title[0].clientWidth);
      });
    });
  });

  it('It should show the whole event row below the plan card and above the result of its task', () => {
    const plan = (status: string) => `<plan>${ JSON.stringify({
      tasks: [
        {
          task:           'T1',
          additionalInfo: '',
          status,
          agent:          'rancher'
        },
        {
          task:           'T2',
          additionalInfo: '',
          status:         'pending',
          agent:          'fleet'
        }
      ],
      approval:      false,
      status:        'in_progress',
      awaitingInput: false
    }) }</plan>`;
    const subtaskEvent = {
      ...agentEvent,
      query:     'T1',
      startedAt: '2026-12-30T09:54:38.957Z'
    };
    const subtaskToolEvent = {
      ...toolEvent,
      startedAt: '2026-12-30T09:54:39.962Z'
    };
    const event = chat.messagesPanel().getEvent('e2');

    receiveFromAgent(['<message>', plan('in_progress'), start(subtaskEvent), start(subtaskToolEvent)]);

    chat.getMessage(2).planning().self().should('be.visible');
    event.isNotCovered();

    // The details stay open when the event ends and when the plan card is updated
    event.toggle().click({ scrollBehavior: 'center' });
    event.details().should('exist');

    receiveFromAgent([
      end({
        ...subtaskToolEvent,
        durationMs: 830
      }),
      mcpResponse,
      'Result of T1.',
      end({
        ...subtaskEvent,
        durationMs: 4230,
        tokens:     220
      }),
      plan('completed'),
      '</message>'
    ]);

    chat.getMessage(2).isCompleted();
    event.details().should('exist');
    event.isNotCovered();

    // The plan card is sticky: compare the places with the panel scrolled to the top
    chat.messagesPanel().scrollTop();
    chat.messagesPanel().areInOrder(
      () => chat.getMessage(2).planning().self(),
      () => chat.messagesPanel().getEvent('e1').self(),
      () => event.self(),
      () => chat.messagesPanel().getText('Result of T1.')
    );
  });

  it('It should expand and collapse the details with the keyboard', () => {
    receiveFromAgent(['<message>', start(agentEvent), end({
      ...agentEvent,
      durationMs: 4230,
      tokens:     220
    }), '</message>']);

    const event = chat.messagesPanel().getEvent('e1');

    event.toggle().should('have.attr', 'aria-expanded', 'false');
    event.details().should('not.exist');

    event.toggle().focus().type('{enter}');
    event.toggle().should('have.attr', 'aria-expanded', 'true');
    event.details().should('contain', 'List the pods').and('contain', '220');
    event.startedAt().should('contain', new Date(agentEvent.startedAt).toLocaleTimeString());

    event.toggle().focus().type('{enter}');
    event.toggle().should('have.attr', 'aria-expanded', 'false');
    event.details().should('not.exist');
  });

  it('It should show no processing label at the bottom of the chat in any phase', () => {
    const noLabel = () => chat.messagesPanel().processingState().should('not.exist');

    sendSimulatedRequest(chat);
    noLabel();

    receiveFromAgent(['<message>', start(agentEvent), start(toolEvent)]);
    chat.messagesPanel().getEvent('e2').running().should('exist');
    noLabel();

    receiveFromAgent(['There is one pod.', '<processing-ui-tools/>']);
    chat.messagesPanel().getText('There is one pod.').should('exist');
    noLabel();

    receiveFromAgent(['<confirmation-response>{"type": "external", "name": "scale", "args": {"replicas": 2}}</confirmation-response>', '</message>']);
    chat.getMessage(3).confirmButton().should('exist');
    noLabel();
  });

  it('It should keep the details of an event open when other events are added and when the event ends', () => {
    receiveFromAgent(['<message>', start(agentEvent), start(toolEvent)]);

    const event = chat.messagesPanel().getEvent('e2');

    event.title().should('contain', 'Rancher');
    event.tool().should('contain', 'listPods');
    event.toggle().click();
    event.details().should('exist');

    receiveFromAgent([
      end({
        ...toolEvent,
        durationMs: 830
      }),
      'There is one pod.',
      start(uiToolsEvent)
    ]);

    chat.messagesPanel().getEvent('e3').self().should('exist');
    event.duration().should('exist');
    event.details().should('exist');

    receiveFromAgent([
      end({
        ...agentEvent,
        durationMs: 4230,
        tokens:     220
      }),
      '</message>'
    ]);

    chat.getMessage(2).isCompleted();
    event.details().should('exist');
  });

  it('It should show the resources, UI tools and links once, with the answer, and the UI tools selection below the answer', () => {
    receiveFromAgent([
      '<message>',
      start(agentEvent),
      'Looking for the pods.',
      start(toolEvent),
      end({
        ...toolEvent,
        durationMs: 830
      }),
      mcpResponse,
      '<mcp-doclink>https://www.rancher.com/why-rancher</mcp-doclink>',
      'There is one pod.',
      start(uiToolsEvent),
      `<ui-tools>${ JSON.stringify([{
        toolName: 'show-yaml',
        input:    {
          yaml:              'kind: Pod',
          resourceKind:      'Pod',
          resourceNamespace: 'default',
          resourceName:      'nginx'
        }
      }]) }</ui-tools>`,
      end({
        ...uiToolsEvent,
        durationMs: 1200
      }),
      '</message>'
    ]);

    chat.getMessage(2).isCompleted();
    chat.getMessage(2).resourceButton({ name: 'nginx' }).should('have.length', 1);
    chat.getMessage(2).sourceLink(0).should('have.length', 1).and('contain.text', 'Why Rancher');
    chat.getMessage(2).tool().showYaml('Pod', 'default', 'nginx').should('have.length', 1);

    chat.messagesPanel().areInOrder(
      () => chat.messagesPanel().getEvent('e1').self(),
      () => chat.messagesPanel().getText('Looking for the pods.'),
      () => chat.messagesPanel().getEvent('e2').self(),
      () => chat.messagesPanel().getText('There is one pod.'),
      () => chat.getMessage(2).resourceButton({ name: 'nginx' }),
      () => chat.messagesPanel().getEvent('e3').self()
    );
    chat.messagesPanel().areInOrder(
      () => chat.messagesPanel().getText('There is one pod.'),
      () => chat.getMessage(2).tool().showYaml('Pod', 'default', 'nginx'),
      () => chat.messagesPanel().getEvent('e3').self()
    );
    chat.messagesPanel().areInOrder(
      () => chat.messagesPanel().getText('There is one pod.'),
      () => chat.getMessage(2).sourceLink(0),
      () => chat.messagesPanel().getEvent('e3').self()
    );
  });

  it('It should not let the user send a request while the sign-in is open, and show the Stop button until the end of the message', () => {
    stubSignIn();
    sendSimulatedRequest(chat);

    receiveFromAgent(['<message>', authentication]);

    chat.getMessage(4).confirmButton().should('be.visible');
    chat.console().sendButton().should('not.exist');
    chat.console().stopButton().should('exist');

    chat.getMessage(4).confirmButton().click();
    cy.get('@wsSend').should('have.been.calledWith', 'authentication_confirmed');

    chat.console().stopButton().should('exist');

    receiveFromAgent([start(agentEvent), 'There is one pod.']);

    chat.messagesPanel().getText('There is one pod.').should('exist');
    chat.console().stopButton().should('exist');
    chat.messagesPanel().areInOrder(
      () => chat.getMessage(4).self(),
      () => chat.messagesPanel().getEvent('e1').self(),
      () => chat.messagesPanel().getText('There is one pod.')
    );

    receiveFromAgent(['</message>']);

    chat.getMessage(3).isCompleted();
    chat.console().stopButton().should('not.exist');
    chat.console().sendButton().should('exist');
  });

  [
    {
      name: 'a sign-in request',
      stop: () => receiveFromAgent([authentication])
    },
    {
      name: 'the end of the message',
      stop: () => receiveFromAgent(['</message>'])
    },
    {
      name: 'the end of the connection',
      stop: () => cy.window().then((win) => getSocket(win).close())
    }
  ].forEach(({ name, stop }) => {
    it(`It should not show an event as running, nor its duration, after ${ name }`, () => {
      const event = chat.messagesPanel().getEvent('e1');

      receiveFromAgent(['<message>', 'Let me see.', start(agentEvent)]);
      event.running().should('exist');

      stop();

      event.running().should('not.exist');
      event.duration().should('not.exist');
      chat.messagesPanel().areInOrder(() => chat.messagesPanel().getText('Let me see.'), () => event.self());
    });
  });

  it('It should keep the place of the system messages that are added while a request runs', () => {
    const chatMenu = new ChatPanelMenuPo();

    sendSimulatedRequest(chat);
    receiveFromAgent(['<message>', start(agentEvent)]);
    chat.messagesPanel().getEvent('e1').self().should('exist');

    chatMenu.toggleMenu();
    chatMenu.clickOption('Turn Auto-Scroll OFF');
    chat.getMessage(4).containsTextValue('auto-scroll');

    receiveFromAgent([start(toolEvent), 'There is one pod.', '<error>{"message": "boom"}</error>']);
    chat.getMessage(5).containsTextValue('boom');

    receiveFromAgent([start(uiToolsEvent), '</message>']);
    chat.getMessage(3).isCompleted();

    chat.messagesPanel().areInOrder(
      () => chat.messagesPanel().getEvent('e1').self(),
      () => chat.getMessage(4).self(),
      () => chat.messagesPanel().getEvent('e2').self(),
      () => chat.messagesPanel().getText('There is one pod.'),
      () => chat.getMessage(5).self(),
      () => chat.messagesPanel().getEvent('e3').self()
    );
  });

  it('It should show that the user stopped the request below its events, which are no longer running', () => {
    sendSimulatedRequest(chat);
    receiveFromAgent(['<message>', start(agentEvent), start(toolEvent)]);
    chat.messagesPanel().getEvent('e2').running().should('exist');

    chat.console().stopMessage();
    cy.get('@wsSend').should('have.been.calledWithMatch', '"stop"');

    receiveFromAgent(['<stop-message>{"reason": "message-manual-stop"}</stop-message>', '</message>']);

    chat.getMessage(3).isCompleted();
    chat.getMessage(4).containsTextValue('You stopped the previous response.');

    ['e1', 'e2'].forEach((id) => {
      chat.messagesPanel().getEvent(id).running().should('not.exist');
      chat.messagesPanel().getEvent(id).duration().should('not.exist');
    });

    chat.messagesPanel().areInOrder(
      () => chat.messagesPanel().getEvent('e1').self(),
      () => chat.messagesPanel().getEvent('e2').self(),
      () => chat.getMessage(4).self()
    );
  });

  it('It should show a question sent while a request runs below the events of that request and above its own', () => {
    const suggestion = 'Show the logs of nginx';
    const nextEvent = {
      ...agentEvent,
      id:        'e3',
      query:     undefined,
      startedAt: '2026-12-30T09:54:45.120Z'
    };

    receiveFromAgent([
      '<message>',
      'There is one pod.',
      `<ui-tools>${ JSON.stringify([{
        toolName: 'suggestions',
        input:    { suggestion1: suggestion }
      }]) }</ui-tools>`,
      '</message>'
    ]);
    chat.getMessage(2).isCompleted();

    sendSimulatedRequest(chat, 'List the pods', 3);
    receiveFromAgent(['<message>', start(agentEvent), start(toolEvent)]);
    chat.messagesPanel().getEvent('e2').running().should('exist');

    // The console sends nothing while a request runs, but the suggestions of an earlier answer do
    chat.messagesPanel().selectSuggestion(suggestion);
    cy.get('@wsSend').should('have.been.calledWithMatch', suggestion);
    chat.getMessage(5).containsTextValue(suggestion);

    receiveFromAgent([
      '<stop-message>{"reason": "new-request"}</stop-message>',
      '</message>',
      '<message>',
      start(nextEvent),
      'Hello.',
      end({
        ...nextEvent,
        durationMs: 6,
        tokens:     110
      }),
      '</message>'
    ]);

    chat.getMessage(6).isCompleted();

    ['e1', 'e2'].forEach((id) => {
      chat.messagesPanel().getEvent(id).running().should('not.exist');
    });

    chat.messagesPanel().areInOrder(
      () => chat.messagesPanel().getEvent('e1').self(),
      () => chat.messagesPanel().getEvent('e2').self(),
      () => chat.getMessage(5).self(),
      () => chat.messagesPanel().getEvent('e3').self(),
      () => chat.messagesPanel().getText('Hello.')
    );
  });

  it('It should show the answer without events, label and tags with an agent that does not send the event ids', () => {
    const released = {
      name:  'rancher',
      query: 'List the pods'
    };

    receiveFromAgent(['<message>', start(released)]);
    chat.messagesPanel().processingState().should('not.exist');

    receiveFromAgent([end(released), 'There is one pod.', '<processing-ui-tools/>', '</message>']);

    chat.getMessage(2).isCompleted();
    chat.getMessage(2).containsTextValue('There is one pod.');
    chat.getMessage(2).self().should('not.contain.text', 'processing-');
    chat.messagesPanel().getEvents().should('not.exist');
    chat.messagesPanel().processingState().should('not.exist');
  });
});
