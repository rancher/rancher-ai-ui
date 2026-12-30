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

  /**
   * Check that the Send button shows the play icon only
   */
  checkSendButtonIcon() {
    this.sendButton().find('.icon')
      .should('have.length', 1)
      .and('be.visible')
      .and('have.class', 'icon-play')
      .and('not.have.class', 'icon-send');
  }

  /**
   * Check that the Stop button shows the stop icon, or its fallback on Rancher versions without it
   */
  checkStopButtonIcon() {
    this.stopButton().find('.icon')
      .should('have.length', 1)
      .and('have.attr', 'class')
      .and('match', /icon-(stop|close)/);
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
}