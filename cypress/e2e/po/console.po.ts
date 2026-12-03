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
}