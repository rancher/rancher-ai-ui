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

  thoughts() {
    return this.details().find('[data-testid="rancher-ai-ui-chat-event-thoughts"]');
  }

  /**
   * Asserts that all the thoughts can be read: not cut at the sides, and not covered from the first line to the last one.
   */
  thoughtsAreReadable() {
    return this.thoughts().should(($thoughts) => {
      const thoughts = $thoughts[0];
      const panel = thoughts.closest('[data-testid="rancher-ai-ui-chat-messages"]')!;

      expect(thoughts.scrollWidth, 'width of the thoughts').to.be.at.most(thoughts.clientWidth);
      expect(thoughts.scrollHeight, 'height of the thoughts').to.be.at.most(thoughts.clientHeight);
      expect(thoughts.getBoundingClientRect().right, 'right side of the thoughts').to.be.at.most(panel.getBoundingClientRect().right);

      [0, 0.5, 1].forEach((part) => {
        const lineTop = () => {
          const { top, height } = thoughts.getBoundingClientRect();

          return top + 4 + (height - 8) * part;
        };

        // Close to the bottom of the panel: a sticky plan card stays at the top
        panel.scrollTop += lineTop() - panel.getBoundingClientRect().bottom + 20;

        const elementAtPoint = thoughts.ownerDocument.elementFromPoint(thoughts.getBoundingClientRect().left + 4, lineTop());

        expect(thoughts.contains(elementAtPoint), `thoughts are on top at ${ part * 100 }%`).to.equal(true);
      });
    });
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

/**
 * The Events of the thinking phases, by their order in the chat. The UI makes their ids.
 */
export class ThinkingEventPo extends ChatEventPo {
  constructor(index: number) {
    super('');
    this.self = () => cy.get('[data-testid^="rancher-ai-ui-chat-event-thinking-"]').eq(index);
  }
}
