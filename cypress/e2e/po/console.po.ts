import ComponentPo from '@rancher/cypress/e2e/po/components/component.po';

class AgentItemPo extends ComponentPo {
  constructor(name: string) {
    super(`[data-testid="rancher-ai-ui-multi-agent-select-option-${ name }"]`);
  }

  select() {
    this.self().click();
  }

  checkSelected() {
    this.self().find('.icon-checkmark').should('exist');
  }

  checkNotSelected() {
    this.self().find('.icon-checkmark').should('not.exist');
  }
}

class SelectAgentPo extends ComponentPo {
  constructor() {
    super('[data-testid="rancher-ai-ui-multi-agent-select"]');
  }

  open() {
    this.self().click();
  }

  agentItem(name: string) {
    return new AgentItemPo(name);
  }
}

export class ConsolePo extends ComponentPo {
  constructor() {
    super('[data-testid="rancher-ai-ui-chat-console"]');
  }

  isNotDisabled() {
    return this.self().should('not.have.class', 'disabled-panel');
  }

  textarea() {
    return this.self().get('textarea[data-testid="rancher-ai-ui-chat-input-textarea"]');
  }

  sendButton() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-console-send-message"]');
  }

  stopButton() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-console-stop-message"]');
  }

  speechButton() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-console-speech-toggle"]');
  }

  speechError() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-console-speech-error"]');
  }

  selectAgent() {
    return new SelectAgentPo();
  }

  llmInfo() {
    return this.self().get('[data-testid="rancher-ai-ui-chat-console-llm-info"]');
  }

  sendMessage(value: string) {
    this.textarea().type(value).type('{enter}');
  }

  enter() {
    this.textarea().type('{enter}');
  }

  stopMessage() {
    return this.stopButton().click();
  }

  autocompleteOverlay() {
    return this.self().find('.chat-input-complete');
  }

  tabBadge() {
    return this.self().find('.tab-label');
  }

  llmModelLabel() {
    return this.self().find('.llm-model-label');
  }

  verifyResultsLink() {
    return this.self().contains('Verify the results.');
  }

  tokenUsageLoading() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-console-token-usage-loading"]');
  }

  tokenUsage() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-console-token-usage"]');
  }

  tokenUsageLink() {
    return this.tokenUsage().find('.inline-button');
  }

  tokenUsageContent() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-console-token-usage-content"]');
  }

  tokenUsageNotAvailable() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-console-token-usage-not-available"]');
  }

  tokenUsagePartial() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-console-token-usage-partial"]');
  }

  manualContextActions() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-console-manual-context-actions"]');
  }

  addManualContextButton() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-console-add-context"]');
  }

  /**
   * The "Add context" menu is rendered in a popover, outside the console.
   */
  addManualContextOption(id: string) {
    return cy.get(`[data-testid="rancher-ai-ui-chat-console-add-context-${ id }"]`);
  }

  snapshotOption() {
    return this.addManualContextOption('snapshot');
  }

  startSnapshot() {
    this.addManualContextButton().click();
    this.snapshotOption().click();
    this.snapshotHighlight().should('exist');
  }

  closeSnapshotHint() {
    return this.snapshotHint().find('[data-testid="banner-close"]').click();
  }

  snapshotHint() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-console-snapshot-hint"]');
  }

  /**
   * Highlight overlay rendered on the page while selecting a UI area (outside the chat panel).
   */
  snapshotHighlight() {
    return cy.get('[data-testid="rancher-ai-ui-snapshot-highlight"]');
  }

  /**
   * Starts the area selection and selects the given element of the Rancher UI.
   * `trigger` dispatches the events on the element itself, so the whole element is selected.
   */
  takeSnapshot(areaSelector: string) {
    this.startSnapshot();
    cy.get(areaSelector).first().trigger('mousemove', { force: true }).trigger('click', { force: true });
  }

  /**
   * Sends a key to the area selection (listened at document level), e.g. ArrowUp, ArrowDown, Enter.
   */
  pressSnapshotKey(key: string) {
    return cy.document().trigger('keydown', { key });
  }

  cancelSnapshot() {
    return this.pressSnapshotKey('Escape');
  }

  uploadFileOption() {
    return this.addManualContextOption('file');
  }

  clipboardOption() {
    return this.addManualContextOption('clipboard');
  }

  fileInput() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-console-add-context-file-input"]');
  }

  addContextError() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-console-add-context-error"]');
  }

  /**
   * Selects the "Upload file" option. The native file picker is stubbed (aliased as `filePicker`): it cannot be driven by Cypress.
   */
  openFilePicker() {
    this.fileInput().then(($input) => {
      const click = $input[0].click as any;

      // Uploading several files in one test reuses the same stub
      if (typeof click?.resetHistory === 'function') {
        click.resetHistory();
      } else {
        cy.stub($input[0], 'click').as('filePicker');
      }
    });
    this.addManualContextButton().click();
    this.uploadFileOption().click();
    // The menu can't be opened again while it is still closing
    this.uploadFileOption().should('not.exist');
    cy.get('@filePicker').should('have.been.calledOnce');
  }

  /**
   * Selects the "Upload file" option and picks the given file.
   * The file is set on the hidden input, as the user would do with the native file picker.
   */
  uploadFile(fileName: string, contents: string | number[]) {
    this.openFilePicker();
    this.fileInput().selectFile({
      contents: typeof contents === 'string' ? Cypress.Buffer.from(contents) : Cypress.Buffer.from(contents),
      fileName,
    }, { force: true });
  }

  /**
   * Stubs the clipboard API of the app window, Cypress cannot grant the clipboard permission in every browser.
   */
  stubClipboard(text: string) {
    cy.window().then((win) => {
      Object.defineProperty(win.navigator, 'clipboard', {
        value:        { readText: cy.stub().as('clipboardReadText').resolves(text) },
        configurable: true,
      });
    });
  }

  /**
   * Stubs a clipboard read that is denied by the browser (e.g. permission prompt refused).
   */
  stubClipboardDenied() {
    cy.window().then((win) => {
      Object.defineProperty(win.navigator, 'clipboard', {
        value:        { readText: cy.stub().as('clipboardReadText').rejects(new win.DOMException('Read permission denied.', 'NotAllowedError')) },
        configurable: true,
      });
    });
  }

  /**
   * Removes the clipboard API from the app window, as in non-secure contexts.
   */
  removeClipboard() {
    cy.window().then((win) => {
      Object.defineProperty(win.navigator, 'clipboard', {
        value:        undefined,
        configurable: true,
      });
    });
  }

  pasteClipboard() {
    this.addManualContextButton().click();
    this.clipboardOption().click();
  }
}