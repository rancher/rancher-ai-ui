import ComponentPo from '@rancher/cypress/e2e/po/components/component.po';
import { MessagePo, ErrorMessagePo } from '@/cypress/e2e/po/message.po';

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
   * Cypress 16's default `modern` visibilityStrategy relies on Element.checkVisibility(), which
   * does not consider overflow-y: auto clipping as hidden.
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

  getMessages() {
    return this.self().find('[data-testid^="rancher-ai-ui-chat-message-box-"]');
  }

  getMessage(id: string | number) {
    return new MessagePo(id.toString());
  }

  getErrorMessage(index: number) {
    return new MessagePo(index.toString());
  }

  getSystemErrorMessage(index: number) {
    return new ErrorMessagePo(index.toString());
  }
}
