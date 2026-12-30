import ComponentPo from '@rancher/cypress/e2e/po/components/component.po';

export default class ChatEventPo extends ComponentPo {
  constructor(id: string) {
    super(`[data-testid="rancher-ai-ui-chat-event-${ id }"]`);
  }

  toggle() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-event-toggle"]');
  }

  icon() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-event-icon"]');
  }

  title() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-event-title"]');
  }

  details() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-event-details"]');
  }
}
