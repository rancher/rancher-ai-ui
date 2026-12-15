import HomePagePo from '@rancher/cypress/e2e/po/pages/home.po';
import { WorkloadsDeploymentsListPagePo } from '@rancher/cypress/e2e/po/pages/explorer/workloads/workloads-deployments.po';
import ChatPo from '@/cypress/e2e/po/chat.po';
import ContextPo from '@/cypress/e2e/po/context.po';
import { ConsolePo } from '@/cypress/e2e/po/console.po';
import { rancherAgentConfig, fleetAgentConfig, provisioningAgentConfig } from '@/cypress/e2e/blueprints/aiAgentConfigs';

const FILE_NAME = 'pod.yaml';
const FILE_CONTENT = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: nginx\n';
const CLIPBOARD_LABEL = 'Clipboard';
const CLIPBOARD_CONTENT = 'Warning  BackOff  pod/nginx  Back-off restarting failed container';

describe('Feature: Upload context from a file or the clipboard', () => {
  const chat = new ChatPo();
  const context = new ContextPo();
  const chatConsole = new ConsolePo();

  const expectSentMessage = (prompt: string, assert: (message: any) => void) => cy.get('@wsSend').should((spy: any) => {
    const payloads = spy.args.map((args: string[]) => {
      try {
        return JSON.parse(args[0]);
      } catch {
        return null;
      }
    });
    const message = payloads.find((p: any) => p?.prompt === prompt);

    expect(message, 'WS message').to.not.equal(undefined);
    assert(message);
  });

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

  it('Test 1: Add context menu lists the Upload file option', () => {
    chatConsole.addManualContextButton().click();

    chatConsole.snapshotOption().should('be.visible');
    chatConsole.uploadFileOption()
      .should('be.visible')
      .and('contain.text', 'Upload file')
      .find('i.icon')
      .should('have.class', 'icon-upload');
  });

  it('Test 2: Selecting Upload file opens the file picker', () => {
    chatConsole.openFilePicker();

    context.tag(FILE_NAME).should('not.exist');
  });

  it('Test 3: A selected file is added as a new context tag and sent with the next message only', () => {
    const prompt = 'What does this file describe?';

    chatConsole.uploadFile(FILE_NAME, FILE_CONTENT);
    context.tag(FILE_NAME).should('be.visible');

    cy.enqueueLLMResponse({ text: ['It describes an nginx pod.'] });

    chat.sendMessage(prompt);

    expectSentMessage(prompt, (message) => {
      expect(message.context.file.name).to.equal(FILE_NAME);
      expect(message.context.file.content).to.equal(FILE_CONTENT);
    });

    chat.getMessage(2).context(FILE_NAME).should('exist');
    context.tag(FILE_NAME).should('not.exist');
  });

  it('Test 4: Every uploaded file is added as a new context tag', () => {
    chatConsole.uploadFile(FILE_NAME, FILE_CONTENT);
    // The file is read asynchronously
    context.tag(FILE_NAME).should('be.visible');

    chatConsole.uploadFile('service.yaml', 'kind: Service\n');

    context.tag(FILE_NAME).should('be.visible');
    context.tag('service.yaml').should('be.visible');
  });

  it('Test 5: Cancelling the file picker does not add any context tag', () => {
    chatConsole.openFilePicker();
    // No file selected
    chatConsole.fileInput().trigger('change', { force: true });

    chatConsole.fileInput().should(($input) => expect(($input[0] as HTMLInputElement).files?.length || 0).to.equal(0));
    chatConsole.addContextError().should('not.exist');
    context.tag(FILE_NAME).should('not.exist');
  });

  it('Test 6: Binary files are not added as context and an error is shown', () => {
    chatConsole.uploadFile('image.png', [0x89, 0x50, 0x4E, 0x47, 0x00, 0x00]);

    chatConsole.addContextError().should('be.visible').and('contain.text', 'Only text files');
    context.tag('image.png').should('not.exist');
  });

  it('Test 7: Copy from clipboard option is not shown when the clipboard is empty', () => {
    chatConsole.stubClipboard('');

    chatConsole.addManualContextButton().click();
    cy.get('@clipboardReadText').should('have.been.called');

    chatConsole.uploadFileOption().should('be.visible');
    chatConsole.clipboardOption().should('not.exist');
  });

  it('Test 8: Copy from clipboard option is shown when the clipboard is not empty', () => {
    chatConsole.stubClipboard(CLIPBOARD_CONTENT);

    chatConsole.addManualContextButton().click();

    chatConsole.clipboardOption()
      .should('be.visible')
      .and('contain.text', 'Copy from clipboard')
      .find('i.icon')
      .should('have.class', 'icon-copy');
  });

  it('Test 9: Copy from clipboard adds the clipboard text as a new context tag', () => {
    const prompt = 'Why is this pod failing?';

    chatConsole.stubClipboard(CLIPBOARD_CONTENT);
    chatConsole.pasteClipboard();

    context.tag(CLIPBOARD_LABEL).should('be.visible');

    cy.enqueueLLMResponse({ text: ['The container keeps crashing.'] });

    chat.sendMessage(prompt);

    expectSentMessage(prompt, (message) => {
      expect(message.context.clipboard).to.equal(CLIPBOARD_CONTENT);
    });

    context.tag(CLIPBOARD_LABEL).should('not.exist');
  });

  it('Test 10: Copy from clipboard option is not shown when the clipboard read is denied', () => {
    chatConsole.stubClipboardDenied();

    chatConsole.addManualContextButton().click();
    cy.get('@clipboardReadText').should('have.been.called');

    chatConsole.uploadFileOption().should('be.visible');
    chatConsole.clipboardOption().should('not.exist');
    chatConsole.addContextError().should('not.exist');
  });

  it('Test 11: Copy from clipboard option is not shown when the clipboard API is not available', () => {
    chatConsole.removeClipboard();

    chatConsole.addManualContextButton().click();

    chatConsole.uploadFileOption().should('be.visible');
    chatConsole.clipboardOption().should('not.exist');
    chatConsole.addContextError().should('not.exist');
  });

  it('Test 12: Copying from the clipboard again overwrites the clipboard context tag', () => {
    const prompt = 'What is wrong with this pod?';
    const newContent = 'Error: ImagePullBackOff pod/nginx';

    chatConsole.stubClipboard(CLIPBOARD_CONTENT);
    chatConsole.pasteClipboard();
    context.tag(CLIPBOARD_LABEL).should('be.visible');
    // The menu can't be opened again while it is still closing
    chatConsole.clipboardOption().should('not.exist');

    chatConsole.stubClipboard(newContent);
    chatConsole.pasteClipboard();
    chatConsole.clipboardOption().should('not.exist');

    context.allTags().filter('[data-testid^="rancher-ai-ui-context-tag-Clipboard"]').should('have.length', 1);

    cy.enqueueLLMResponse({ text: ['The image cannot be pulled.'] });

    chat.sendMessage(prompt);

    expectSentMessage(prompt, (message) => {
      expect(message.context.clipboard).to.equal(newContent);
      expect(Object.keys(message.context).filter((tag) => tag.startsWith('clipboard'))).to.deep.equal(['clipboard']);
    });
  });

  it('Test 14: Copy from clipboard option is not shown when the clipboard contains only whitespaces', () => {
    chatConsole.stubClipboard('  \n\t ');

    chatConsole.addManualContextButton().click();
    cy.get('@clipboardReadText').should('have.been.called');

    chatConsole.uploadFileOption().should('be.visible');
    chatConsole.clipboardOption().should('not.exist');
    chatConsole.addContextError().should('not.exist');
  });

  it('Test 15: Copy from clipboard option is hidden when the clipboard has been emptied since the last check', () => {
    chatConsole.stubClipboard(CLIPBOARD_CONTENT);

    chatConsole.addManualContextButton().click();
    chatConsole.clipboardOption().should('be.visible');

    // Close the menu
    chatConsole.addManualContextButton().click();
    chatConsole.uploadFileOption().should('not.exist');

    chatConsole.stubClipboard('');

    chatConsole.addManualContextButton().click();
    cy.get('@clipboardReadText').should('have.been.called');

    chatConsole.uploadFileOption().should('be.visible');
    chatConsole.clipboardOption().should('not.exist');
    chatConsole.addContextError().should('not.exist');
    context.tag(CLIPBOARD_LABEL).should('not.exist');
  });

  it('Test 16: Adding file or clipboard context does not restore removed context, and Reset restores only provided context', () => {
    context.allTags().should('have.length.gte', 1);

    context.allTags().first().then(($tag) => {
      const testId = $tag.attr('data-testid') || '';
      const removedTagLabel = testId.replace('rancher-ai-ui-context-tag-', '');

      context.removeFirstTag();

      context.tag(removedTagLabel).should('not.exist');
      context.resetButton().should('be.visible');

      chatConsole.uploadFile(FILE_NAME, FILE_CONTENT);
      context.tag(FILE_NAME).should('be.visible');
      context.tag(removedTagLabel).should('not.exist');

      chatConsole.stubClipboard(CLIPBOARD_CONTENT);
      chatConsole.pasteClipboard();
      context.tag(CLIPBOARD_LABEL).should('be.visible');
      context.tag(removedTagLabel).should('not.exist');
      context.resetButton().should('be.visible');

      context.resetButton().click();

      context.tag(FILE_NAME).should('not.exist');
      context.tag(CLIPBOARD_LABEL).should('not.exist');
      context.tag(removedTagLabel).should('be.visible');
      context.resetButton().should('not.exist');
    });
  });
});

describe('Feature: Upload context from a file or the clipboard - disabled state', () => {
  const chat = new ChatPo();
  const chatConsole = new ConsolePo();
  const agentConfigs = [rancherAgentConfig, fleetAgentConfig, provisioningAgentConfig];

  beforeEach(() => {
    cy.login();
  });

  afterEach(() => {
    agentConfigs.forEach((config) => cy.updateAgentConfig({
      ...config,
      spec: { enabled: true }
    }));
    cy.redeployRancherAIAgent();
  });

  it('Test 13: Add context options are disabled together with the + button when the console is disabled', () => {
    // Without available agents the chat reports a system error and the console is disabled
    agentConfigs.forEach((config) => cy.updateAgentConfig({
      ...config,
      spec: { enabled: false }
    }));

    HomePagePo.goTo();

    chat.open();
    chat.isNotReady();
    chat.getSystemErrorMessage(1).containsText('No AI agents are available');

    chatConsole.stubClipboard('Some clipboard text');

    chatConsole.addManualContextButton().should('be.visible').and('be.disabled');
    chatConsole.fileInput().should('be.disabled');

    // The menu with the Upload file and Copy from clipboard options can't be opened
    chatConsole.uploadFileOption().should('not.exist');
    chatConsole.clipboardOption().should('not.exist');
  });
});
