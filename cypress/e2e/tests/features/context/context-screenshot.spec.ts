import { WorkloadsDeploymentsListPagePo } from '@rancher/cypress/e2e/po/pages/explorer/workloads/workloads-deployments.po';
import ChatPo from '@/cypress/e2e/po/chat.po';
import ContextPo from '@/cypress/e2e/po/context.po';
import { ConsolePo } from '@/cypress/e2e/po/console.po';

const SCREENSHOT_LABEL = 'Screenshot';
const SCREENSHOT_AREA = '[data-testid="sortable-table-list-container"]';

describe('Feature: UI screenshot context', () => {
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

  it('Test 1: Screenshot entry point is visible and accessible in the chat console', () => {
    chatConsole.screenshotButton()
      .should('be.visible')
      .and('have.attr', 'aria-label', 'Select an area of the page to share with Liz')
      .and('have.attr', 'aria-pressed', 'false');
  });

  it('Test 1b: Screenshot entry point uses the search icon', () => {
    chatConsole.screenshotButton().find('i.icon').should('have.class', 'icon-search');
    chatConsole.screenshotButton().find('.icon-snapshot').should('not.exist');
  });

  it('Test 2: Selection mode highlights an area of the Rancher UI and excludes the chat panel', () => {
    chatConsole.screenshotButton().click();

    chatConsole.screenshotHint().should('be.visible');
    chatConsole.screenshotButton().should('have.attr', 'aria-pressed', 'true');

    // The highlight is a click-through (pointer-events: none) fixed overlay, which Cypress' visibility
    // check reports as covered, so assert its display and geometry instead.
    cy.get(SCREENSHOT_AREA).first().trigger('mousemove', { force: true });
    chatConsole.screenshotHighlight().should('have.css', 'display', 'block');
    cy.get(SCREENSHOT_AREA).first().then(($area) => {
      const rect = $area[0].getBoundingClientRect();

      chatConsole.screenshotHighlight().should(($h) => {
        expect(parseFloat($h[0].style.width)).to.be.closeTo(rect.width, 1);
        expect(parseFloat($h[0].style.height)).to.be.closeTo(rect.height, 1);
      });
    });

    chatConsole.textarea().trigger('mousemove', { force: true });
    chatConsole.screenshotHighlight().should('have.css', 'display', 'none');

    chatConsole.cancelScreenshot();
  });

  it('Test 3: Selection mode can be cancelled with Escape without adding context', () => {
    chatConsole.screenshotButton().click();
    chatConsole.screenshotHighlight().should('exist');

    chatConsole.cancelScreenshot();

    chatConsole.screenshotHighlight().should('not.exist');
    chatConsole.screenshotHint().should('not.exist');
    context.tag(SCREENSHOT_LABEL).should('not.exist');
  });

  it('Test 4: Selection mode can be cancelled with the cancel control', () => {
    chatConsole.screenshotButton().click();
    chatConsole.screenshotHighlight().should('exist');

    chatConsole.screenshotButton().click();

    chatConsole.screenshotHighlight().should('not.exist');
    context.tag(SCREENSHOT_LABEL).should('not.exist');
  });

  it('Test 5: Confirming a selection adds a screenshot context tag that can be removed before sending', () => {
    chatConsole.takeScreenshot(SCREENSHOT_AREA);

    chatConsole.screenshotHighlight().should('not.exist');
    context.tag(SCREENSHOT_LABEL).should('be.visible');

    context.removeTag(SCREENSHOT_LABEL);
    context.tag(SCREENSHOT_LABEL).should('not.exist');
  });

  it('Test 6: Sent message includes the screenshot metadata in the WS payload and shows the screenshot tag', () => {
    const prompt = 'What do you see in this screenshot?';

    chatConsole.takeScreenshot(SCREENSHOT_AREA);
    context.tag(SCREENSHOT_LABEL).should('be.visible');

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
      expect(message.context.screenshot.page.path).to.contain('apps.deployment');
      expect(message.context.screenshot.area.testId).to.equal('sortable-table-list-container');
      expect(JSON.stringify(message.context.screenshot).length).to.be.at.most(8000);
    });

    const userMessage = chat.getMessage(2);

    userMessage.containsText(prompt);
    userMessage.context(SCREENSHOT_LABEL).should('exist');

    // The screenshot is attached to a single message only
    context.tag(SCREENSHOT_LABEL).should('not.exist');
  });
});
