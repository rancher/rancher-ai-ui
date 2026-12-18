import HomePagePo from '@rancher/cypress/e2e/po/pages/home.po';
import ChatPo from '@/cypress/e2e/po/chat.po';

const longResponsePayload = {
  text: [
    ' very very very very very very very very',
    ' very very very very very very very very',
    ' very very very very very very very very',
    ' very very very very very very very very',
    ' very very very very very very very very',
    ' very very very very very very very very',
    ' long response',
  ]
};

/**
 * Replaces the browser Web Speech API with a controllable fake, so the tests do not depend
 * on a real microphone nor on the browser speech service.
 */
function mockSpeechRecognition(supported = true) {
  cy.on('window:before:load', (win: any) => {
    win.webkitSpeechRecognition = undefined;
    win.SpeechRecognition = undefined;
    win.__speechRecognitionInstances = [];

    if (!supported) {
      return;
    }

    win.SpeechRecognition = class {
      lang = '';
      started = false;
      stopped = false;
      aborted = false;
      onresult: any = null;
      onerror: any = null;
      onend: any = null;

      constructor() {
        win.__speechRecognitionInstances.push(this);
      }

      start() {
        this.started = true;
      }

      stop() {
        this.stopped = true;
        this.onend?.();
      }

      abort() {
        this.aborted = true;
      }
    };
  });
}

function lastRecognition(): Cypress.Chainable<any> {
  return cy.window().its('__speechRecognitionInstances').its('length').should('be.gt', 0)
    .then(() => cy.window().then((win: any) => win.__speechRecognitionInstances[win.__speechRecognitionInstances.length - 1]));
}

/**
 * Simulates the browser delivering the transcript recognized so far (interim or final).
 */
function speak(transcript: string, isFinal = true) {
  lastRecognition().then((recognition) => {
    const result: any = [{ transcript }];

    result.isFinal = isFinal;
    recognition.onresult?.({
      resultIndex: 0,
      results:     [result]
    });
  });
}

describe('Feature: console-speech-recognition', () => {
  const chat = new ChatPo();

  // A chat without id is not initialized yet, which disables the console
  const setChatInitialized = (initialized: boolean) => {
    cy.window().then((win: any) => {
      const store = win.$globalApp.$store;

      if (!initialized) {
        win.chatIdBeforeTest = store.getters['rancher-ai-ui/chat/metadata']?.chatId;
      }

      store.commit('rancher-ai-ui/chat/setMetadata', { chatId: initialized ? win.chatIdBeforeTest : null });
    });

    cy.get(`[data-testid="rancher-ai-ui-chat-panel-${ initialized ? 'ready' : 'not-ready' }"]`).should('exist');
  };

  function openChat(supported = true) {
    mockSpeechRecognition(supported);
    cy.login();
    HomePagePo.goTo();
    chat.open();
    chat.isReady();
    chat.getMessage(1).isCompleted();
  }

  afterEach(() => {
    cy.clearLLMResponses();
    cy.cleanChatHistory();
  });

  describe('Supported browser', () => {
    beforeEach(() => {
      openChat();
    });

    it('It should show the microphone button when the browser supports speech recognition', () => {
      chat.console().speechButton()
        .should('be.visible')
        .and('have.attr', 'aria-pressed', 'false')
        .and('have.attr', 'aria-label', 'Start voice input');
      chat.console().sendButton().should('exist');
    });

    it('It should start listening when clicking the microphone button', () => {
      chat.console().speechButton().click();

      chat.console().speechButton()
        .should('have.class', 'listening')
        .and('have.attr', 'aria-pressed', 'true')
        .and('have.attr', 'aria-label', 'Stop voice input');
      lastRecognition().its('started').should('eq', true);
    });

    it('It should show the single words in the input text as soon as they are spoken', () => {
      chat.console().textarea().type('List');
      chat.console().speechButton().click();

      speak('all', false);
      chat.console().textarea().should('have.value', 'List all');

      speak('all the', false);
      chat.console().textarea().should('have.value', 'List all the');

      speak('all the pods', false);
      chat.console().textarea().should('have.value', 'List all the pods');

      chat.console().speechButton().should('have.attr', 'aria-pressed', 'true');
      lastRecognition().its('stopped').should('eq', false);
    });

    it('It should turn off the recognition at the final word and append the speech to the input text without sending it', () => {
      chat.console().textarea().type('List');
      chat.console().speechButton().click();

      speak('all the', false);
      speak('all the pods');

      chat.console().textarea().should('have.value', 'List all the pods');
      chat.console().speechButton()
        .should('have.attr', 'aria-pressed', 'false')
        .and('not.have.class', 'listening');
      lastRecognition().its('stopped').should('eq', true);
      chat.getMessage(2).self().should('not.exist');

      chat.console().sendButton().click();

      chat.getMessage(2).containsText('List all the pods');
    });

    it('It should stop listening when clicking the microphone button again or when the recognition ends', () => {
      chat.console().speechButton().click();
      chat.console().speechButton().should('have.attr', 'aria-pressed', 'true');

      chat.console().speechButton().click();
      chat.console().speechButton().should('have.attr', 'aria-pressed', 'false').and('not.have.class', 'listening');
      lastRecognition().its('stopped').should('eq', true);

      chat.console().speechButton().click();
      chat.console().speechButton().should('have.attr', 'aria-pressed', 'true');

      lastRecognition().then((recognition) => recognition.onend());
      chat.console().speechButton().should('have.attr', 'aria-pressed', 'false');
    });

    it('It should disable the microphone button while a message is being processed', () => {
      cy.enqueueLLMResponse(longResponsePayload);

      chat.sendMessage('User request');

      chat.console().stopButton().should('exist');
      chat.console().speechButton().should('be.disabled');

      chat.getMessage(3).isCompleted();
      chat.console().speechButton().should('not.be.disabled');
    });

    it('It should show an error message and reset the listening state when the recognition fails', () => {
      chat.console().speechButton().click();

      lastRecognition().then((recognition) => recognition.onerror({ error: 'not-allowed' }));

      chat.console().speechButton().should('have.attr', 'aria-pressed', 'false');
      chat.console().speechError()
        .should('be.visible')
        .and('contain.text', 'Microphone access was denied');
    });

    it('It should use the Rancher UI locale as recognition language', () => {
      chat.console().speechButton().click();

      lastRecognition().its('lang').should('eq', 'en-US');
    });

    it('It should stop the recognition when the chat panel is closed', () => {
      chat.console().speechButton().click();
      chat.console().speechButton().should('have.attr', 'aria-pressed', 'true');

      chat.close();

      lastRecognition().its('aborted').should('eq', true);
    });

    it('It should disable the microphone button when the console is disabled', () => {
      chat.console().speechButton().click();
      chat.console().speechButton().should('have.attr', 'aria-pressed', 'true');

      setChatInitialized(false);

      chat.console().speechButton()
        .should('be.disabled')
        .and('have.attr', 'aria-pressed', 'false');
      lastRecognition().its('stopped').should('eq', true);

      setChatInitialized(true);

      chat.console().speechButton().should('not.be.disabled');
    });

    it('It should make the microphone button keyboard accessible (Enter/Space toggles listening)', () => {
      chat.console().speechButton().focus();
      chat.console().speechButton().should('have.focus').and('not.have.attr', 'tabindex', '-1');

      chat.console().speechButton().trigger('keydown', { key: 'Enter' });
      chat.console().speechButton()
        .should('have.attr', 'aria-pressed', 'true')
        .and('have.attr', 'aria-label', 'Stop voice input');
      lastRecognition().its('started').should('eq', true);

      chat.console().speechButton().trigger('keydown', { key: ' ' });
      chat.console().speechButton()
        .should('have.attr', 'aria-pressed', 'false')
        .and('have.attr', 'aria-label', 'Start voice input');
      lastRecognition().its('stopped').should('eq', true);
    });
  });

  describe('Unsupported browser', () => {
    beforeEach(() => {
      openChat(false);
    });

    it('It should hide the microphone button when the browser does not support speech recognition', () => {
      chat.console().textarea().should('be.visible');
      chat.console().sendButton().should('exist');
      chat.console().speechButton().should('not.exist');
    });
  });
});
