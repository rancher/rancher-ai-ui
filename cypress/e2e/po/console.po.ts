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

  sendButtonIcon() {
    return this.sendButton().find('i.icon');
  }

  stopButton() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-console-stop-message"]');
  }

  stopButtonIcon() {
    return this.stopButton().find('i.icon');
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