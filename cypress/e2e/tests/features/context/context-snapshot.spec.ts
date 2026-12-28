import { WorkloadsDeploymentsListPagePo } from '@rancher/cypress/e2e/po/pages/explorer/workloads/workloads-deployments.po';
import ChatPo from '@/cypress/e2e/po/chat.po';
import ContextPo from '@/cypress/e2e/po/context.po';
import { ConsolePo } from '@/cypress/e2e/po/console.po';

const SNAPSHOT_LABEL = 'Snapshot';
const SNAPSHOT_AREA = '[data-testid="sortable-table-list-container"]';
const SNAPSHOT_NESTED_AREA = `${ SNAPSHOT_AREA } > table.sortable-table`;

describe('Feature: UI snapshot context', () => {
  const chat = new ChatPo();
  const context = new ContextPo();
  const chatConsole = new ConsolePo();

  beforeEach(() => {
    cy.login();
    cy.clearLLMResponses();

    const deploymentsListPage = new WorkloadsDeploymentsListPagePo('local', 'apps.deployment' as any);

    deploymentsListPage.goTo();
    deploymentsListPage.waitForPage();

    cy.window().then((win) => {
      cy.spy(win.WebSocket.prototype, 'send').as('wsSend');
    });

    chat.open();
    chat.isReady();
    chat.getMessage(1).isCompleted();
  });

  afterEach(() => {
    cy.cleanChatHistory();
  });

  it('Test 1: Add context control is on the left-hand side of the chat prompt and is accessible', () => {
    chatConsole.manualContextActions().should('be.visible');
    // The manual context actions group is the first item of the prompt action row
    chatConsole.manualContextActions().should(($actions) => expect($actions[0].previousElementSibling).to.equal(null));
    chatConsole.addManualContextButton()
      .should('be.visible')
      .and('have.attr', 'aria-label', 'Add context')
      .and('have.attr', 'aria-haspopup', 'menu')
      .and('have.attr', 'aria-expanded', 'false');
    chatConsole.addManualContextButton().find('i.icon').should('have.class', 'icon-plus');
    chatConsole.self().find('[data-testid="rancher-ai-ui-chat-console-snapshot"]').should('not.exist');
  });

  it('Test 1b: Add context menu lists the Snapshot option', () => {
    chatConsole.addManualContextButton().click();
    chatConsole.addManualContextButton().should('have.attr', 'aria-expanded', 'true');

    chatConsole.snapshotOption()
      .should('be.visible')
      .and('contain.text', 'Take a snapshot of the UI')
      .find('i.icon')
      .should('have.class', 'icon-snapshot');
  });

  it('Test 2: Selection mode highlights an area of the Rancher UI and excludes the chat panel', () => {
    chatConsole.startSnapshot();

    chatConsole.snapshotHint().should('be.visible').and('contain.text', 'Click an area of the page');

    // The highlight is a click-through (pointer-events: none) fixed overlay, which Cypress' visibility
    // check reports as covered, so assert its display and geometry instead.
    cy.get(SNAPSHOT_AREA).first().trigger('mousemove', { force: true });
    chatConsole.snapshotHighlight().should('have.css', 'display', 'block');
    cy.get(SNAPSHOT_AREA).first().then(($area) => {
      const rect = $area[0].getBoundingClientRect();

      chatConsole.snapshotHighlight().should(($h) => {
        expect(parseFloat($h[0].style.width)).to.be.closeTo(rect.width, 1);
        expect(parseFloat($h[0].style.height)).to.be.closeTo(rect.height, 1);
      });
    });

    chatConsole.textarea().trigger('mousemove', { force: true });
    chatConsole.snapshotHighlight().should('have.css', 'display', 'none');

    chatConsole.cancelSnapshot();
  });

  it('Test 3: Selection mode can be cancelled with Escape without adding context', () => {
    chatConsole.startSnapshot();

    chatConsole.cancelSnapshot();

    chatConsole.snapshotHighlight().should('not.exist');
    chatConsole.snapshotHint().should('not.exist');
    context.tag(SNAPSHOT_LABEL).should('not.exist');
  });

  it('Test 4: Selection mode can be cancelled with the info banner close control', () => {
    chatConsole.startSnapshot();
    chatConsole.snapshotHint().should('be.visible');

    chatConsole.closeSnapshotHint();

    chatConsole.snapshotHighlight().should('not.exist');
    chatConsole.snapshotHint().should('not.exist');
    context.tag(SNAPSHOT_LABEL).should('not.exist');
  });

  it('Test 5: Confirming a selection adds a snapshot context tag that can be removed before sending', () => {
    chatConsole.takeSnapshot(SNAPSHOT_AREA);

    chatConsole.snapshotHighlight().should('not.exist');
    context.tag(SNAPSHOT_LABEL).should('be.visible');

    context.removeTag(SNAPSHOT_LABEL);
    context.tag(SNAPSHOT_LABEL).should('not.exist');
  });

  it('Test 5b: Keyboard controls widen (ArrowUp) and narrow (ArrowDown) the selection and Enter selects it', () => {
    const expectHighlightToMatch = (selector: string) => {
      cy.get(selector).first().then(($el) => {
        const rect = $el[0].getBoundingClientRect();

        chatConsole.snapshotHighlight().should(($h) => {
          expect($h[0].style.display).to.equal('block');
          expect(parseFloat($h[0].style.top)).to.be.closeTo(rect.top, 1);
          expect(parseFloat($h[0].style.width)).to.be.closeTo(rect.width, 1);
          expect(parseFloat($h[0].style.height)).to.be.closeTo(rect.height, 1);
        });
      });
    };

    chatConsole.startSnapshot();

    // The nested table is smaller than its container, which also holds the table header actions
    cy.get(SNAPSHOT_NESTED_AREA).first().then(($table) => {
      cy.get(SNAPSHOT_AREA).first().then(($area) => {
        expect($area[0].getBoundingClientRect().height).to.be.greaterThan($table[0].getBoundingClientRect().height);
      });
    });

    cy.get(SNAPSHOT_NESTED_AREA).first().trigger('mousemove', { force: true });
    expectHighlightToMatch(SNAPSHOT_NESTED_AREA);

    chatConsole.pressSnapshotKey('ArrowUp');
    expectHighlightToMatch(SNAPSHOT_AREA);

    chatConsole.pressSnapshotKey('ArrowDown');
    expectHighlightToMatch(SNAPSHOT_NESTED_AREA);

    chatConsole.pressSnapshotKey('ArrowUp');
    expectHighlightToMatch(SNAPSHOT_AREA);

    chatConsole.pressSnapshotKey('Enter');

    chatConsole.snapshotHighlight().should('not.exist');
    chatConsole.snapshotHint().should('not.exist');
    context.tag(SNAPSHOT_LABEL).should('be.visible');
  });

  it('Test 6: Sent message includes the snapshot metadata in the WS payload and shows the snapshot tag', () => {
    const prompt = 'What do you see in this snapshot?';

    chatConsole.takeSnapshot(SNAPSHOT_AREA);
    context.tag(SNAPSHOT_LABEL).should('be.visible');

    cy.enqueueLLMResponse({ text: ['This is the deployments list.'] });

    chat.sendMessage(prompt);

    cy.get('@wsSend').should((spy: any) => {
      const payloads = spy.args.map((args: string[]) => {
        try {
          return JSON.parse(args[0]);
        } catch {
          return null;
        }
      });
      const message = payloads.find((p: any) => p?.prompt === prompt);

      expect(message, 'WS message').to.not.equal(undefined);
      expect(message.context.snapshot.page.path).to.contain('apps.deployment');
      expect(message.context.snapshot.area.testId).to.equal('sortable-table-list-container');
      expect(JSON.stringify(message.context.snapshot).length).to.be.at.most(8000);
    });

    const userMessage = chat.getMessage(2);

    userMessage.containsText(prompt);
    userMessage.context(SNAPSHOT_LABEL).should('exist');

    // The snapshot is attached to a single message only
    context.tag(SNAPSHOT_LABEL).should('not.exist');
  });

  it('Test 7: Adding a snapshot does not restore removed context, and Reset restores only provided context', () => {
    context.allTags().should('have.length.gte', 1);

    context.allTags().first().then(($tag) => {
      const testId = $tag.attr('data-testid') || '';
      const removedTagLabel = testId.replace('rancher-ai-ui-context-tag-', '');

      context.removeFirstTag();

      context.tag(removedTagLabel).should('not.exist');
      context.resetButton().should('be.visible');

      chatConsole.takeSnapshot(SNAPSHOT_AREA);

      context.tag(SNAPSHOT_LABEL).should('be.visible');
      context.tag(removedTagLabel).should('not.exist');
      context.resetButton().should('be.visible');

      context.resetButton().click();

      context.tag(SNAPSHOT_LABEL).should('not.exist');
      context.tag(removedTagLabel).should('be.visible');
      context.resetButton().should('not.exist');
    });
  });
});
