import HomePagePo from '@rancher/cypress/e2e/po/pages/home.po';
import ChatPo from '@/cypress/e2e/po/chat.po';
import { ConsolePo } from '@/cypress/e2e/po/console.po';

describe('Feature: console-input', () => {
  const chat = new ChatPo();
  const console = new ConsolePo();

  beforeEach(() => {
    cy.login();
    HomePagePo.goTo();
    chat.open();
    chat.isReady();
  });

  afterEach(() => {
    cy.cleanChatHistory();
  });

  describe('Prompt history and autocomplete', () => {
    it('Test 1: ArrowUp fills in the last sent message as autocomplete', () => {
      cy.enqueueLLMResponse({ text: 'Hello from AI.' });
      chat.sendMessage('First prompt');
      chat.getMessage(3).isCompleted();

      cy.get('[data-testid="rancher-ai-ui-chat-input-textarea"]').type('{uparrow}');

      console.autocompleteOverlay()
        .should('be.visible')
        .and('contain.text', 'First prompt');
      console.tabBadge()
        .should('be.visible')
        .and('contain.text', 'Tab');

      cy.get('[data-testid="rancher-ai-ui-chat-container"]').screenshot('console-input-test-1-arrowup-shows-autocomplete');
    });

    it('Test 2: Tab accepts the autocomplete suggestion', () => {
      cy.enqueueLLMResponse({ text: 'Hello from AI.' });
      chat.sendMessage('First prompt');
      chat.getMessage(3).isCompleted();

      cy.get('[data-testid="rancher-ai-ui-chat-input-textarea"]').type('{uparrow}');

      console.autocompleteOverlay().should('be.visible');

      cy.get('[data-testid="rancher-ai-ui-chat-input-textarea"]').trigger('keydown', {
        key:     'Tab',
        keyCode: 9,
        which:   9,
        bubbles: true
      });

      console.autocompleteOverlay().should('not.exist');
      cy.get('[data-testid="rancher-ai-ui-chat-input-textarea"]')
        .should('have.value', 'First prompt');

      cy.get('[data-testid="rancher-ai-ui-chat-container"]').screenshot('console-input-test-2-tab-accepts-autocomplete');
    });

    it('Test 3: Multiple ArrowUp presses navigate to older messages', () => {
      cy.enqueueLLMResponse({ text: 'AI response 1.' });
      chat.sendMessage('First prompt');
      chat.getMessage(3).isCompleted();

      cy.enqueueLLMResponse({ text: 'AI response 2.' });
      chat.sendMessage('Second prompt');
      chat.getMessage(5).isCompleted();

      cy.get('[data-testid="rancher-ai-ui-chat-input-textarea"]').type('{uparrow}');
      console.autocompleteOverlay().should('contain.text', 'Second prompt');

      cy.get('[data-testid="rancher-ai-ui-chat-input-textarea"]').type('{uparrow}');
      console.autocompleteOverlay().should('contain.text', 'First prompt');

      cy.get('[data-testid="rancher-ai-ui-chat-input-textarea"]').type('{uparrow}');
      console.autocompleteOverlay().should('contain.text', 'First prompt');

      cy.get('[data-testid="rancher-ai-ui-chat-container"]').screenshot('console-input-test-3-multiple-arrowup-older-messages');
    });

    it('Test 4: ArrowDown navigates forward in prompt history', () => {
      cy.enqueueLLMResponse({ text: 'AI response 1.' });
      chat.sendMessage('First prompt');
      chat.getMessage(3).isCompleted();

      cy.enqueueLLMResponse({ text: 'AI response 2.' });
      chat.sendMessage('Second prompt');
      chat.getMessage(5).isCompleted();

      cy.get('[data-testid="rancher-ai-ui-chat-input-textarea"]').type('{uparrow}');
      cy.get('[data-testid="rancher-ai-ui-chat-input-textarea"]').type('{uparrow}');
      console.autocompleteOverlay().should('contain.text', 'First prompt');

      cy.get('[data-testid="rancher-ai-ui-chat-input-textarea"]').type('{downarrow}');
      console.autocompleteOverlay().should('contain.text', 'Second prompt');

      cy.get('[data-testid="rancher-ai-ui-chat-input-textarea"]').type('{downarrow}');
      console.autocompleteOverlay().should('not.exist');

      cy.get('[data-testid="rancher-ai-ui-chat-container"]').screenshot('console-input-test-4-arrowdown-forward-navigation');
    });

    it('Test 5: Typing clears the autocomplete overlay', () => {
      cy.enqueueLLMResponse({ text: 'Hello from AI.' });
      chat.sendMessage('First prompt');
      chat.getMessage(3).isCompleted();

      cy.get('[data-testid="rancher-ai-ui-chat-input-textarea"]').type('{uparrow}');
      console.autocompleteOverlay().should('be.visible');

      cy.get('[data-testid="rancher-ai-ui-chat-input-textarea"]').type('x');
      console.autocompleteOverlay().should('not.exist');

      cy.get('[data-testid="rancher-ai-ui-chat-container"]').screenshot('console-input-test-5-typing-clears-autocomplete');
    });
  });

  describe('Console footer', () => {
    it('Test 6: LLM model label is visible in the console footer', () => {
      console.llmModelLabel()
        .should('be.visible')
        .and('contain.text', 'Uses AI, running');

      cy.get('[data-testid="rancher-ai-ui-chat-container"]').screenshot('console-input-test-6-llm-model-label');
    });

    it('Test 7: Verify results disclaimer popover opens with correct content', () => {
      console.verifyResultsLink().click();

      /**
       * The popover is rendered via TextLabel.vue which uses RcDropdown (floating-vue).
       * The popper is teleported outside the chat container, so we use the global selector.
       */
      cy.get('.v-popper__popper')
        .filter(':visible')
        .should('contain.text', 'Verify All Results')
        .and('contain.text', 'Use at Your Own Risk')
        .and('contain.text', 'Do Not Share Secrets');

      cy.get('[data-testid="rancher-ai-ui-chat-container"]').screenshot('console-input-test-7-verify-results-popover');
    });
  });

  describe('Send button', () => {
    it('Test 8: Send button renders the play icon instead of the send icon', () => {
      console.sendButton().should('be.visible');
      console.sendButtonIcon()
        .should('have.class', 'icon-play')
        .and('have.class', 'icon-lg')
        .and('not.have.class', 'icon-send');
      console.sendButton().find('.icon-send').should('not.exist');
      console.sendButton().should('have.attr', 'aria-label', 'Send message');

      cy.get('[data-testid="rancher-ai-ui-chat-container"]').screenshot('console-input-test-8-send-button-play-icon');
    });

    it('Test 9: Send button behaviour is unchanged with the play icon', () => {
      console.sendButton().should('be.disabled');

      console.textarea().type('   ');
      console.sendButton().should('be.disabled');
      console.textarea().clear();

      cy.enqueueLLMResponse({ text: 'Hello from AI.' });
      console.textarea().type('Play icon prompt');
      console.sendButton().should('not.be.disabled').click();
      chat.getMessage(2).containsText('Play icon prompt');
      chat.getMessage(3).isCompleted();

      console.sendButtonIcon().should('have.class', 'icon-play');

      cy.enqueueLLMResponse({ text: 'Hello again from AI.' });
      console.sendMessage('Enter key prompt');
      chat.getMessage(4).containsText('Enter key prompt');
      chat.getMessage(5).isCompleted();

      console.sendButtonIcon().should('have.class', 'icon-play');
    });

    it('Test 10: Stop button is unchanged while a response is pending', () => {
      cy.enqueueLLMResponse({
        text: [
          'very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' very very very very very very very very',
          ' long response'
        ],
      });
      console.sendMessage('Pending prompt');
      chat.getMessage(2).containsText('Pending prompt');
      chat.getMessage(3).self().should('exist');

      console.sendButton().should('not.exist');
      console.stopButton()
        .should('be.visible')
        .and('have.attr', 'aria-label', 'Stop message')
        .find('i')
        .should(($el) => {
          expect(['icon-stop', 'icon-close'].some((c) => $el.hasClass(c))).to.equal(true);
          expect($el.hasClass('icon-play')).to.equal(false);
        });

      cy.get('[data-testid="rancher-ai-ui-chat-container"]').screenshot('console-input-test-10-stop-button-pending');

      console.stopMessage();
      chat.getMessage(3).isCompleted();

      console.stopButton().should('not.exist');
      console.sendButtonIcon().should('have.class', 'icon-play');
    });
  });
});
