import HomePagePo from '@rancher/cypress/e2e/po/pages/home.po';
import ChatPo from '@/cypress/e2e/po/chat.po';

/**
 * Deliver the given data to the chat as if it came from the agent, through the chat's open socket
 */
function receiveFromAgent(chunks: string[]) {
  cy.window().then(async(win: any) => {
    const ws = win.$globalApp.$store.getters['rancher-ai-ui/connection/ws'];

    for (const data of chunks) {
      await ws.onmessage(new MessageEvent('message', { data }));
    }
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

  it('It should show the whole event row directly above a plan card', () => {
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

    receiveFromAgent([
      end({
        ...subtaskToolEvent,
        durationMs: 830
      }),
      '<mcp-response>[{"namespace": "default", "kind": "Pod", "cluster": "local", "name": "nginx", "type": "pod"}]</mcp-response>',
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
    event.isNotCovered();

    event.toggle().click();
    event.details().should('exist');
    event.isNotCovered();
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

    event.toggle().focus().type('{enter}');
    event.toggle().should('have.attr', 'aria-expanded', 'false');
    event.details().should('not.exist');
  });

  it('It should show the processing labels and no events with an agent that does not send the event ids', () => {
    const released = {
      name:  'rancher',
      query: 'List the pods'
    };

    receiveFromAgent(['<message>', start(released)]);

    chat.messagesPanel().processingState('Rancher: List the pods').should('exist');

    receiveFromAgent([end(released), 'There is one pod.', '<processing-ui-tools/>']);

    chat.messagesPanel().processingState('Processing UI tools').should('exist');

    receiveFromAgent(['</message>']);

    chat.getMessage(2).isCompleted();
    chat.messagesPanel().getEvents().should('not.exist');
  });
});
