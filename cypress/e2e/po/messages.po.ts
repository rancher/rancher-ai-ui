import ComponentPo from '@rancher/cypress/e2e/po/components/component.po';
import { MessagePo, ErrorMessagePo } from '@/cypress/e2e/po/message.po';
import ChatEventPo, { ThinkingEventPo } from '@/cypress/e2e/po/chat-event.po';

export default class MessagesPo extends ComponentPo {
  constructor() {
    super('[data-testid="rancher-ai-ui-chat-messages"]');
  }

  /**
   * The old label at the bottom of the messages. Use it only to check that it is not there.
   */
  processingState() {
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

  getThinkingEvents() {
    return this.self().find('[data-testid^="rancher-ai-ui-chat-event-thinking-"]');
  }

  getThinkingEvent(index = 0) {
    return new ThinkingEventPo(index);
  }

  /**
   * Asserts that no message shows anything of the thinking phase: no label, no button, no tags and none of the given thoughts.
   */
  haveNoThinking(...thoughts: string[]) {
    return this.self().should(($panel) => {
      const messages = $panel.find('.chat-message');

      expect(messages.find('.icon-thinking-process').length, 'thinking buttons in the messages').to.equal(0);

      ['Thinking', '<think', '</think', ...thoughts].forEach((value) => {
        expect(messages.text()).to.not.contain(value);
      });
    });
  }

  /**
   * The part of an answer with the given text. The Events divide one answer into several parts.
   */
  getText(value: string) {
    return this.self().contains('[data-testid="rancher-ai-ui-chat-message-formatted-content"]', value);
  }

  /**
   * The suggestion with the given text. The index is not enough: every message can have its own suggestions.
   */
  getSuggestion(value: string) {
    return this.self().contains('[data-testid^="rancher-ai-ui-chat-message-list-options-"]', value);
  }

  selectSuggestion(value: string) {
    this.getSuggestion(value).find('.button-group-label').click();
  }

  /**
   * Asserts that every element is entirely above the next one.
   */
  areInOrder(...elements: (() => Cypress.Chainable<any>)[]) {
    elements.slice(1).forEach((lower, i) => {
      elements[i]().then(($upper) => {
        lower().should(($lower) => {
          expect($upper[0].isConnected, 'upper element is in the page').to.equal(true);
          expect($upper[0].getBoundingClientRect().bottom, 'bottom of the upper element').to.be.at.most($lower[0].getBoundingClientRect().top + 1);
        });
      });
    });
  }

  getErrorMessage(index: number) {
    return new MessagePo(index.toString());
  }

  getSystemErrorMessage(index: number) {
    return new ErrorMessagePo(index.toString());
  }
}
