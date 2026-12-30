import ComponentPo from '@rancher/cypress/e2e/po/components/component.po';
import { MessagePo, ErrorMessagePo } from '@/cypress/e2e/po/message.po';
import ChatEventPo from '@/cypress/e2e/po/chat-event.po';

export default class MessagesPo extends ComponentPo {
  constructor() {
    super('[data-testid="rancher-ai-ui-chat-messages"]');
  }

  processingState(label?: string) {
    if (label) {
      return this.self().get(`[data-testid="rancher-ai-ui-processing-message-state-${ label.toLowerCase().replace(/\s/g, '-') }"]`);
    }

    return this.self().get('[data-testid^="rancher-ai-ui-processing-message-state-"]');
  }

  scrollButton() {
    return new ComponentPo('[data-testid="rancher-ai-ui-scroll-button"]');
  }

  scrollTop() {
    this.self().scrollTo('top', {
      duration: 100,
      easing:   'linear'
    });
  }

  /**
   * Asserts that an element is scrolled outside the visible viewport of the messages container.
   */
  shouldBeScrolledOutOfView(el: Cypress.Chainable<any>) {
    return el.should(($el) => {
      const container = $el[0].closest('[data-testid="rancher-ai-ui-chat-messages"]');

      expect(container, 'messages scroll container').to.not.equal(null);

      const containerRect = container!.getBoundingClientRect();
      const elRect = $el[0].getBoundingClientRect();

      expect(elRect.bottom <= containerRect.top || elRect.top >= containerRect.bottom, 'element scrolled out of messages viewport').to.equal(true);
    });
  }

  /**
   * Asserts that the bottom edge of an element is inside the visible viewport of the messages container,
   * meaning that the chat is scrolled down to (at least) the end of the element.
   * `should('be.visible')` can't be used for this: it ignores the clipping of the messages container.
   * If several elements match, the last one (the bottom-most) is checked.
   */
  shouldBeScrolledIntoView(el: Cypress.Chainable<any>) {
    return el.should(($el) => {
      const target = $el[$el.length - 1];
      const container = target.closest('[data-testid="rancher-ai-ui-chat-messages"]');

      expect(container, 'messages scroll container').to.not.equal(null);

      const containerRect = container!.getBoundingClientRect();
      const elRect = target.getBoundingClientRect();

      expect(elRect.bottom > containerRect.top && elRect.bottom <= containerRect.bottom + 1, 'element bottom inside messages viewport').to.equal(true);
    });
  }

  /**
   * Asserts that the chat is scrolled down to (at least) the bottom edge of an element:
   * the element is either inside the visible viewport of the messages container or already scrolled out above it.
   * Use it when newer content can push the element out of the viewport before the assertion runs.
   */
  shouldBeScrolledDownTo(el: Cypress.Chainable<any>) {
    return el.should(($el) => {
      const target = $el[$el.length - 1];
      const container = target.closest('[data-testid="rancher-ai-ui-chat-messages"]');

      expect(container, 'messages scroll container').to.not.equal(null);

      const containerRect = container!.getBoundingClientRect();
      const elRect = target.getBoundingClientRect();

      expect(elRect.bottom <= containerRect.bottom + 1, 'element bottom not below messages viewport').to.equal(true);
    });
  }

  getMessages() {
    return this.self().find('[data-testid^="rancher-ai-ui-chat-message-box-"]');
  }

  getMessage(id: string | number) {
    return new MessagePo(id.toString());
  }

  getEvents() {
    return this.self().find('[data-testid^="rancher-ai-ui-chat-event-"]');
  }

  getEvent(id: string) {
    return new ChatEventPo(id);
  }

  getErrorMessage(index: number) {
    return new MessagePo(index.toString());
  }

  getSystemErrorMessage(index: number) {
    return new ErrorMessagePo(index.toString());
  }
}
