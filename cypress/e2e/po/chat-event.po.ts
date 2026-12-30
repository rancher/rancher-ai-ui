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

  tool() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-event-tool"]');
  }

  running() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-event-running"]');
  }

  duration() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-event-duration"]');
  }

  details() {
    return this.self().find('[data-testid="rancher-ai-ui-chat-event-details"]');
  }

  startedAt() {
    return this.details().find('[data-testid="rancher-ai-ui-chat-event-startedAt"]');
  }

  isNotCovered() {
    return this.self().should(($event) => {
      const event = $event[0];

      // At the bottom of the panel: a sticky plan card stays at the top, and can reach the center of a small panel
      event.scrollIntoView({ block: 'end' });

      const { left, top, bottom } = event.getBoundingClientRect();

      [top + 2, bottom - 2].forEach((y) => {
        const elementAtPoint = event.ownerDocument.elementFromPoint(left + 10, y);

        expect(event.contains(elementAtPoint), `event is on top at y=${ y }`).to.equal(true);
      });
    });
  }
}
