import HomePagePo from '@rancher/cypress/e2e/po/pages/home.po';
import ChatPo from '@/cypress/e2e/po/chat.po';
import { ConsolePo } from '@/cypress/e2e/po/console.po';

type FakeRecognitionMode = 'result' | 'not-allowed' | 'idle';

/**
 * Replaces the browser Web Speech API with a fake implementation, so tests don't need a microphone.
 * Must be called before the chat is opened, as support is detected when the console is mounted.
 */
function stubSpeechRecognition(mode: FakeRecognitionMode, transcript = '') {
  cy.window().then((win: any) => {
    class FakeSpeechRecognition {
      lang = '';
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onresult: any = null;
      onerror: any = null;
      onend: any = null;

      start() {
        win.__speechRecognitionStarted = (win.__speechRecognitionStarted || 0) + 1;

        setTimeout(() => {
          if (mode === 'result') {
            const result = Object.assign([{ transcript }], { isFinal: true });

            this.onresult?.({
              resultIndex: 0,
              results:     [result]
            });
          } else if (mode === 'not-allowed') {
            this.onerror?.({ error: 'not-allowed' });
            this.onend?.();
          }
        }, 100);
      }

      stop() {
        win.__speechRecognitionStopped = (win.__speechRecognitionStopped || 0) + 1;
        setTimeout(() => this.onend?.(), 0);
      }

      abort() {
        this.onend?.();
      }
    }

    win.__speechRecognitionStarted = 0;
    win.__speechRecognitionStopped = 0;
    win.SpeechRecognition = FakeSpeechRecognition;
    win.webkitSpeechRecognition = FakeSpeechRecognition;
  });
}

function removeSpeechRecognition() {
  cy.window().then((win: any) => {
    win.SpeechRecognition = undefined;
    win.webkitSpeechRecognition = undefined;
  });
}

describe('Feature: console-voice-input', () => {
  const chat = new ChatPo();
  const console = new ConsolePo();

  beforeEach(() => {
    cy.login();
    HomePagePo.goTo();
  });

  afterEach(() => {
    cy.cleanChatHistory();
  });

  it('Test 1: the voice input button is hidden when the browser does not support speech recognition', () => {
    removeSpeechRecognition();
    chat.open();
    chat.isReady();

    console.sendButton().should('exist');
    console.voiceInputButton().should('not.exist');
  });

  it('Test 2: clicking the voice input button starts and stops listening', () => {
    stubSpeechRecognition('idle');
    chat.open();
    chat.isReady();

    console.voiceInputButton()
      .should('be.visible')
      .and('have.attr', 'aria-pressed', 'false')
      .and('have.attr', 'aria-label', 'Start voice input');

    console.voiceInputButton().click();

    console.voiceInputButton()
      .should('have.attr', 'aria-pressed', 'true')
      .and('have.attr', 'aria-label', 'Stop voice input')
      .and('have.class', 'listening');
    cy.window().its('__speechRecognitionStarted').should('eq', 1);

    console.voiceInputButton().click();

    console.voiceInputButton()
      .should('have.attr', 'aria-pressed', 'false')
      .and('not.have.class', 'listening');
    cy.window().its('__speechRecognitionStopped').should('eq', 1);
  });

  it('Test 3: recognized speech is appended to the input and the message is not sent automatically', () => {
    stubSpeechRecognition('result', 'show me the pods');
    chat.open();
    chat.isReady();

    console.textarea().type('Hello');
    console.voiceInputButton().click();

    console.textarea().should('have.value', 'Hello show me the pods');
    console.sendButton().should('not.be.disabled');
    chat.getMessages().should('not.contain.text', 'show me the pods');

    console.voiceInputButton().click();
    cy.enqueueLLMResponse({ text: 'Here are the pods.' });
    console.sendButton().click();
    chat.getMessage(2).containsText('Hello show me the pods');
    chat.getMessage(3).isCompleted();
  });

  it('Test 4: microphone permission denied stops listening and shows a message', () => {
    stubSpeechRecognition('not-allowed');
    chat.open();
    chat.isReady();

    console.voiceInputButton().click();

    console.voiceInputButton()
      .should('have.attr', 'aria-pressed', 'false')
      .and('have.class', 'error');
    console.voiceInputError()
      .should('exist')
      .and('contain.text', 'Microphone access was denied');
    console.textarea().should('not.be.disabled');
  });
});
